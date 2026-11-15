package hoststats

import (
	"context"
	"errors"
	"github.com/shirou/gopsutil/v4/cpu"
	"github.com/shirou/gopsutil/v4/mem"
	"testing"
	"time"
)

func TestSamplerIntervalsAndFailures(t *testing.T) {
	counters := cpu.TimesStat{User: 100, Idle: 100, Guest: 50}
	var cpuError, errorMemory error
	memory := &mem.VirtualMemoryStat{Total: 1024, Available: 256}
	sampler := &Sampler{readCPU: func(context.Context, bool) ([]cpu.TimesStat, error) { return []cpu.TimesStat{counters}, cpuError }, readMemory: func(context.Context) (*mem.VirtualMemoryStat, error) { return memory, errorMemory }}
	now := time.Now()
	first := sampler.Sample(now)
	if first.CPU != nil || first.Memory == nil || first.Memory.UsedPercent != 75 {
		t.Fatal(first)
	}
	counters.User += 10
	counters.Idle += 30
	counters.Guest += 100
	next := sampler.Sample(now.Add(time.Second))
	if next.CPU == nil || next.CPU.Percent != 25 || next.CPU.IntervalMS != 1000 {
		t.Fatal(next)
	}
	cpuError = errors.New("unavailable")
	errorMemory = cpuError
	failed := sampler.Sample(now.Add(2 * time.Second))
	if failed.CPU != nil || failed.Memory != nil {
		t.Fatal("stale values carried forward")
	}
	cpuError = nil
	errorMemory = nil
	if sampler.Sample(now.Add(3*time.Second)).CPU != nil {
		t.Fatal("failure gap was bridged")
	}
	counters.User = 0
	if sampler.Sample(now.Add(4*time.Second)).CPU != nil {
		t.Fatal("counter reset was treated as use")
	}
	counters.User = 10
	if sampler.Sample(now.Add(10*time.Minute)).CPU != nil {
		t.Fatal("long gap was bridged")
	}
	memory.Available = memory.Total + 1
	if sampler.Sample(now.Add(11*time.Minute)).Memory != nil {
		t.Fatal("invalid memory accepted")
	}
}
func TestVisibleSystemMemory(t *testing.T) {
	sampler := New()
	sample := sampler.Sample(time.Now())
	if sample.Scope != "system_visible" {
		t.Fatal(sample.Scope)
	}
	if sample.Memory == nil {
		t.Fatal("system memory collection unavailable")
	}
	time.Sleep(100 * time.Millisecond)
	next := sampler.Sample(time.Now())
	if next.CPU == nil || next.CPU.Percent < 0 || next.CPU.Percent > 100 {
		t.Fatal("system CPU collection unavailable")
	}
}
