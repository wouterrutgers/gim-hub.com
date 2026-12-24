package main

import (
	"fmt"
	"time"

	"github.com/gorilla/websocket"
)

var waiting = []byte(`{"type":"waiting"}`)
var ended = []byte(`{"type":"ended"}`)

func viewerCount(n int, snapshot bool) []byte {
	return []byte(fmt.Sprintf(`{"type":"viewers","count":%d,"snapshot":%t}`, n, snapshot))
}

type peer struct {
	conn      *websocket.Conn
	publisher bool
	out       chan []byte
}

type packet struct {
	peer *peer
	data []byte
}

func (p *peer) read(r *room) {
	defer p.conn.Close()
	if p.publisher {
		p.conn.SetReadLimit((8 << 20) + 1)
	}
	refresh := func(string) error {
		return p.conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	}
	p.conn.SetPongHandler(refresh)
	refresh("")
	for {
		kind, data, err := p.conn.ReadMessage()
		if err != nil || !p.publisher || kind != websocket.BinaryMessage || len(data) < 3 || data[0] > 1 || data[1] != 0x1f || data[2] != 0x8b {
			break
		}
		select {
		case r.packets <- packet{p, data}:
		case <-r.done:
			return
		}
	}
	select {
	case r.packets <- packet{p, nil}:
	case <-r.done:
	}
}

func (p *peer) send(data []byte) {
	select {
	case p.out <- data:
	default:
		// A slow viewer needs a new snapshot, not an incomplete sequence.
		p.conn.Close()
	}
}

func (p *peer) finish(data []byte) {
	p.send(data)
	close(p.out)
}

func (p *peer) write() {
	defer p.conn.Close()
	tick := time.NewTicker(3 * time.Second)
	defer tick.Stop()
	for {
		var kind int
		var data []byte
		select {
		case msg, open := <-p.out:
			if !open {
				return
			}
			kind, data = websocket.TextMessage, msg
			if msg[0] <= 1 {
				kind = websocket.BinaryMessage
			}
		case <-tick.C:
			kind = websocket.PingMessage
		}
		p.conn.SetWriteDeadline(time.Now().Add(3 * time.Second))
		if p.conn.WriteMessage(kind, data) != nil {
			return
		}
	}
}
