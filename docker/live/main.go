package main

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/redis/go-redis/v9"
)

type ticket struct {
	Role          string
	Group, Member int64
	Session       string
}

type relay struct {
	db    *redis.Client
	rooms sync.Map
}

func main() {
	url := os.Getenv("LIVE_REDIS_URL")
	if url == "" {
		return
	}
	options, err := redis.ParseURL(url)
	if err != nil {
		log.Fatal("Invalid LIVE_REDIS_URL")
	}
	options.ContextTimeoutEnabled = true
	r := &relay{db: redis.NewClient(options)}
	mux := http.NewServeMux()
	mux.Handle("GET /live", r)
	addr := os.Getenv("LIVE_LISTEN_ADDR")
	if addr == "" {
		addr = ":8090"
	}
	server := http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	log.Fatal(server.ListenAndServe())
}

func (r *relay) ServeHTTP(w http.ResponseWriter, req *http.Request) {
	upgrader := websocket.Upgrader{HandshakeTimeout: 5 * time.Second}
	conn, err := upgrader.Upgrade(w, req, nil)
	if err != nil {
		return
	}

	t := r.redeemTicket(req.Context(), conn)
	if t == nil {
		conn.Close()
		return
	}

	key := fmt.Sprintf("gimhub:live:%d:%d", t.Group, t.Member)
	id := key + ":" + t.Session
	p := &peer{conn: conn, publisher: t.Role == "publish", out: make(chan []byte, 8)}
	candidate := &room{
		db: r.db, key: key, session: t.Session, viewers: make(map[*peer]bool),
		join: make(chan *peer), packets: make(chan packet), done: make(chan struct{}),
	}

	for {
		actual, loaded := r.rooms.LoadOrStore(id, candidate)
		if !loaded {
			go func() {
				candidate.run(p)
				r.rooms.Delete(id)
				close(candidate.done)
			}()
			return
		}
		active := actual.(*room)
		select {
		case active.join <- p:
			return
		case <-active.done:
			// The last viewer disconnected while this one was joining.
		}
	}
}

func (r *relay) redeemTicket(ctx context.Context, conn *websocket.Conn) *ticket {
	conn.SetReadLimit(512)
	conn.SetReadDeadline(time.Now().Add(5 * time.Second))
	var auth struct{ Ticket string }
	if conn.ReadJSON(&auth) != nil || len(auth.Ticket) != 64 {
		return nil
	}
	if _, err := hex.DecodeString(auth.Ticket); err != nil {
		return nil
	}

	var t ticket
	raw, err := r.db.GetDel(ctx, "gimhub:live:ticket:"+auth.Ticket).Bytes()
	if err != nil || json.Unmarshal(raw, &t) != nil {
		return nil
	}
	if (t.Role != "publish" && t.Role != "watch") || t.Group < 1 || t.Member < 1 || t.Session == "" {
		return nil
	}
	return &t
}

// A room belongs to one plugin session. An old connection cannot extend
// or remove demand for a different login of the same player.
var renew = redis.NewScript(`
	if redis.call("GET", KEYS[1]) ~= ARGV[1] then return 0 end
	redis.call("SET", KEYS[2], ARGV[1], "EX", 10)
	return 1
`)
var clearDemand = redis.NewScript(`
	if redis.call("GET", KEYS[1]) == ARGV[1] then
		return redis.call("DEL", KEYS[1])
	end
	return 0
`)

type room struct {
	db           *redis.Client
	key, session string
	viewers      map[*peer]bool // true once the viewer has a complete snapshot
	publisher    *peer
	join         chan *peer
	packets      chan packet
	done         chan struct{}
}

func (r *room) refresh() bool {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	ok, err := renew.Run(ctx, r.db, []string{r.key + ":session", r.key + ":demand"}, r.session).Int()
	return err == nil && ok == 1
}

func (r *room) run(first *peer) {
	tick := time.NewTicker(3 * time.Second)
	defer tick.Stop()
	defer func() {
		for v := range r.viewers {
			v.finish(ended)
		}
		if r.publisher != nil {
			r.publisher.finish(viewerCount(0, false))
		}
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		clearDemand.Run(ctx, r.db, []string{r.key + ":demand"}, r.session)
	}()

	if !r.add(first) {
		return
	}
	for len(r.viewers) > 0 {
		select {
		case p := <-r.join:
			if !r.add(p) {
				return
			}
		case <-tick.C:
			if !r.refresh() {
				return
			}
			if r.publisher != nil {
				r.publisher.send(viewerCount(len(r.viewers), false))
			}
		case msg := <-r.packets:
			if msg.data == nil {
				r.remove(msg.peer)
				continue
			}
			for v, ready := range r.viewers {
				if ready || msg.data[0] == 1 {
					v.send(msg.data)
					r.viewers[v] = true
				}
			}
		}
	}
}

func (r *room) add(p *peer) bool {
	if p.publisher && (r.publisher != nil || len(r.viewers) == 0) {
		p.conn.Close()
		return true
	}
	if !r.refresh() {
		p.conn.Close()
		return false
	}
	if p.publisher {
		r.publisher = p
	} else {
		r.viewers[p] = false
		p.send(waiting)
	}
	go p.read(r)
	go p.write()
	if r.publisher != nil {
		r.publisher.send(viewerCount(len(r.viewers), true))
	}
	return true
}

func (r *room) remove(p *peer) {
	close(p.out)
	if p == r.publisher {
		r.publisher = nil
		for v := range r.viewers {
			r.viewers[v] = false
			v.send(waiting)
		}
	} else {
		delete(r.viewers, p)
		if r.publisher != nil && len(r.viewers) > 0 {
			r.publisher.send(viewerCount(len(r.viewers), false))
		}
	}
}
