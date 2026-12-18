package main

import (
	"context"
	"time"
)

// Publication only for fresh data. Never authorize a connection based on schema alone.
type service struct {
	check   func() (bool, error)
	publish func(context.Context) error
	schema  func(context.Context) bool
	commit  func() error
}

func (s service) ready(ctx context.Context, fresh bool) error {
	for {
		if ctx.Err() != nil {
			return denied
		}
		ok, err := s.check()
		if err != nil {
			return denied
		}
		if ok {
			break
		}
		select {
		case <-ctx.Done():
			return denied
		case <-time.After(100 * time.Millisecond):
		}
	}
	if fresh {
		if s.publish(ctx) != nil {
			return denied
		}
	}
	for i := 0; i < 15; i++ {
		ok, err := s.check()
		if err != nil || !ok || ctx.Err() != nil {
			return denied
		}
		if s.schema(ctx) {
			if ok, err = s.check(); err != nil || !ok || ctx.Err() != nil {
				return denied
			}
			if fresh {
				return s.commit()
			}
			return nil
		}
		select {
		case <-ctx.Done():
			return denied
		case <-time.After(150 * time.Millisecond):
		}
	}
	return denied
}
