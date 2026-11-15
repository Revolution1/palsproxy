package splithttp

// upload_queue is a specialized priorityqueue + channel to reorder generic
// packets by a sequence number

import (
	"container/heap"
	"io"
	"sync"
	"sync/atomic"

	"github.com/xtls/xray-core/common/errors"
)

type Packet struct {
	Reader  io.ReadCloser
	Payload []byte
	Seq     uint64
}

type uploadQueue struct {
	reader          io.ReadCloser
	readerMutex     sync.Mutex
	stop            chan struct{}
	stopOnce        sync.Once
	nomore          bool
	pushedPackets   chan Packet
	writeCloseMutex sync.Mutex
	heap            uploadHeap
	nextSeq         uint64
	closed          atomic.Bool
	maxPackets      int
}

func NewUploadQueue(maxPackets int) *uploadQueue {
	return &uploadQueue{
		pushedPackets: make(chan Packet, maxPackets),
		heap:          uploadHeap{},
		nextSeq:       0,
		stop:          make(chan struct{}),
		maxPackets:    maxPackets,
	}
}

func (h *uploadQueue) Push(p Packet) error {
	h.writeCloseMutex.Lock()
	defer h.writeCloseMutex.Unlock()

	if h.closed.Load() {
		return errors.New("packet queue closed")
	}
	if h.nomore {
		return errors.New("h.reader already exists")
	}
	if p.Reader != nil {
		h.nomore = true
	}
	select {
	case h.pushedPackets <- p:
		return nil
	case <-h.stop:
		return errors.New("packet queue closed")
	}
}

func (h *uploadQueue) Close() error {
	h.stopOnce.Do(func() { h.closed.Store(true); close(h.stop) })
	h.writeCloseMutex.Lock()
	// Detach the active reader once; closing it must unblock its Read.
	h.readerMutex.Lock()
	reader := h.reader
	h.reader = nil
	h.readerMutex.Unlock()
	for {
		select {
		case p := <-h.pushedPackets:
			if p.Reader != nil {
				_ = p.Reader.Close()
			}
		default:
			h.writeCloseMutex.Unlock()
			if reader != nil {
				return reader.Close()
			}
			return nil
		}
	}
}

func (h *uploadQueue) Read(b []byte) (int, error) {
	h.readerMutex.Lock()
	reader := h.reader
	h.readerMutex.Unlock()
	if reader != nil {
		return reader.Read(b)
	}

	if h.closed.Load() {
		return 0, io.EOF
	}

	if len(h.heap) == 0 {
		packet, more := h.nextPacket()
		if !more {
			return 0, io.EOF
		}
		if packet.Reader != nil {
			h.readerMutex.Lock()
			if h.closed.Load() {
				h.readerMutex.Unlock()
				_ = packet.Reader.Close()
				return 0, io.EOF
			}
			h.reader = packet.Reader
			h.readerMutex.Unlock()
			return packet.Reader.Read(b)
		}
		heap.Push(&h.heap, packet)
	}

	for len(h.heap) > 0 {
		packet := heap.Pop(&h.heap).(Packet)
		n := 0

		if packet.Seq == h.nextSeq {
			copy(b, packet.Payload)
			n = min(len(b), len(packet.Payload))

			if n < len(packet.Payload) {
				// partial read
				packet.Payload = packet.Payload[n:]
				heap.Push(&h.heap, packet)
			} else {
				h.nextSeq = packet.Seq + 1
			}

			return n, nil
		}

		// misordered packet
		if packet.Seq > h.nextSeq {
			if len(h.heap) > h.maxPackets {
				// the "reassembly buffer" is too large, and we want to
				// constrain memory usage somehow. let's tear down the
				// connection, and hope the application retries.
				return 0, errors.New("packet queue is too large")
			}
			heap.Push(&h.heap, packet)
			packet2, more := h.nextPacket()
			if !more {
				return 0, io.EOF
			}
			heap.Push(&h.heap, packet2)
		}
	}

	return 0, nil
}

func (h *uploadQueue) nextPacket() (Packet, bool) {
	select {
	case <-h.stop:
		return Packet{}, false
	case p := <-h.pushedPackets:
		return p, true
	}
}

// heap code directly taken from https://pkg.go.dev/container/heap
type uploadHeap []Packet

func (h uploadHeap) Len() int           { return len(h) }
func (h uploadHeap) Less(i, j int) bool { return h[i].Seq < h[j].Seq }
func (h uploadHeap) Swap(i, j int)      { h[i], h[j] = h[j], h[i] }

func (h *uploadHeap) Push(x any) {
	// Push and Pop use pointer receivers because they modify the slice's length,
	// not just its contents.
	*h = append(*h, x.(Packet))
}

func (h *uploadHeap) Pop() any {
	old := *h
	n := len(old)
	x := old[n-1]
	*h = old[0 : n-1]
	return x
}
