package core

import (
	"errors"
	"palsproxy/agent/internal/usage"
	"time"

	"github.com/xtls/xray-core/features/stats"
)

// Usage is cumulative within Epoch, in client direction, without resetting the
// core counters. It is not an acknowledged or durable accounting batch.
type Usage = usage.Sample
type MemberUsage = usage.Member

func (r *Runtime) Usage() (Usage, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	raw, err := r.rawUsage()
	if err != nil {
		return Usage{}, err
	}
	return r.sinceBaseline(raw)
}

func (r *Runtime) sinceBaseline(raw Usage) (Usage, error) {
	if r.baseline == nil {
		return raw, nil
	}
	raw.Members = append([]MemberUsage(nil), raw.Members...)
	for i, m := range raw.Members {
		base := r.baseline[m.MemberID]
		if base.UploadBytes > m.UploadBytes || base.DownloadBytes > m.DownloadBytes {
			return Usage{}, errors.New("proxy counters regressed")
		}
		raw.Members[i].UploadBytes -= base.UploadBytes
		raw.Members[i].DownloadBytes -= base.DownloadBytes
	}
	return raw, nil
}

func (r *Runtime) xrayBaseline(id string) MemberUsage {
	manager := r.instance.GetFeature(stats.ManagerType()).(stats.Manager)
	value := func(direction string) int64 {
		if c := manager.GetCounter("user>>>" + id + ">>>traffic>>>" + direction); c != nil {
			return c.Value()
		}
		return 0
	}
	return MemberUsage{MemberID: id, UploadBytes: value("uplink"), DownloadBytes: value("downlink")}
}

func (r *Runtime) rawUsage() (Usage, error) {
	if r.instance == nil || r.state != "running" {
		return Usage{}, errors.New("proxy usage is unavailable")
	}
	if r.instance.muxServer != nil {
		return Usage{Epoch: r.epoch, Revision: r.applied, SampledAt: time.Now().UTC(), Members: r.instance.muxServer.sample(), OnlineCoverage: "core_excludes_loopback"}, nil
	}
	if r.instance.accountProxy != nil {
		return Usage{Epoch: r.epoch, Revision: r.applied, SampledAt: time.Now().UTC(), Members: r.instance.accountProxy.sample(), OnlineCoverage: "core_excludes_loopback"}, nil
	}
	manager, ok := r.instance.GetFeature(stats.ManagerType()).(stats.Manager)
	if !ok || manager == nil {
		return Usage{}, errors.New("proxy counters are unavailable")
	}
	result := Usage{Epoch: r.epoch, Revision: r.applied, SampledAt: time.Now().UTC(), Members: make([]MemberUsage, 0, len(r.members)), OnlineCoverage: "core_excludes_loopback"}
	for _, id := range r.members {
		counterName := id
		if mapped, ok := r.counterNames[id]; ok {
			counterName = mapped
		}
		values := [2]int64{}
		for i, direction := range []string{"uplink", "downlink"} {
			// Xray registers per-user counters lazily on first dispatch.
			if counter := manager.GetCounter("user>>>" + counterName + ">>>traffic>>>" + direction); counter != nil {
				values[i] = counter.Value()
			}
			if values[i] < 0 {
				return Usage{}, errors.New("invalid proxy counter")
			}
		}
		active := 0
		if online := manager.GetOnlineMap("user>>>" + counterName + ">>>online"); online != nil {
			active = online.Count()
		}
		result.Members = append(result.Members, MemberUsage{id, values[0], values[1], active})
	}
	return result, nil
}
