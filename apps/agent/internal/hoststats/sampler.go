package hoststats

import (
	"context"
	"math"
	"strconv"
	"time"

	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/mem"
)

type CPU struct {
	Percent    float64 `json:"percent"`
	IntervalMS int64   `json:"interval_ms"`
}
type Memory struct {
	TotalBytes     string  `json:"total_bytes"`
	AvailableBytes string  `json:"available_bytes"`
	UsedPercent    float64 `json:"used_percent"`
}
type Sample struct {
	Scope  string  `json:"scope"`
	CPU    *CPU    `json:"cpu"`
	Memory *Memory `json:"memory"`
}

// Sampler belongs to one heartbeat reporter, which serializes access.
type Sampler struct {
	readCPU    func(context.Context, bool) ([]cpu.TimesStat, error)
	readMemory func(context.Context) (*mem.VirtualMemoryStat, error)
	previous   []float64
	previousAt time.Time
}

func New() *Sampler {
	return &Sampler{readCPU: cpu.TimesWithContext, readMemory: mem.VirtualMemoryWithContext}
}
func (s *Sampler) Sample(now time.Time) Sample {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	result := Sample{Scope: "system_visible"}
	counters, err := s.readCPU(ctx, false)
	if err == nil && len(counters) == 1 {
		c := counters[0]
		values := []float64{c.User, c.Nice, c.System, c.Idle, c.Iowait, c.Irq, c.Softirq, c.Steal}
		valid := true
		for _, value := range values {
			if math.IsNaN(value) || math.IsInf(value, 0) || value < 0 {
				valid = false
			}
		}
		if valid {
			interval := now.Sub(s.previousAt)
			if len(s.previous) == len(values) && interval.Milliseconds() > 0 && interval <= 5*time.Minute {
				total, idle := 0.0, 0.0
				for index, value := range values {
					delta := value - s.previous[index]
					if delta < 0 {
						valid = false
					}
					total += delta
					if index == 3 || index == 4 {
						idle += delta
					}
				}
				if valid && total > 0 && !math.IsInf(total, 0) {
					result.CPU = &CPU{Percent: math.Max(0, math.Min(100, (total-idle)/total*100)), IntervalMS: interval.Milliseconds()}
				}
			}
			s.previous = values
			s.previousAt = now
		} else {
			s.previous = nil
		}
	} else {
		s.previous = nil
	}
	memory, err := s.readMemory(ctx)
	if err == nil && memory != nil && memory.Total > 0 && memory.Available <= memory.Total {
		result.Memory = &Memory{TotalBytes: strconv.FormatUint(memory.Total, 10), AvailableBytes: strconv.FormatUint(memory.Available, 10), UsedPercent: float64(memory.Total-memory.Available) / float64(memory.Total) * 100}
	}
	return result
}
