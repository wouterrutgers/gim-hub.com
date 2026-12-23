package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/redis/go-redis/v9"
)

func TestWatchSession(t *testing.T) {
	redisServer, err := exec.LookPath("redis-server")
	if err != nil {
		t.Skip("Requires redis-server")
	}
	socket := filepath.Join(t.TempDir(), "redis.sock")
	server := exec.Command(redisServer, "--port", "0", "--save", "", "--unixsocket", socket)
	if err := server.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() {
		server.Process.Kill()
		server.Wait()
	}()
	ctx := context.Background()
	db := redis.NewClient(&redis.Options{Network: "unix", Addr: socket})
	defer db.Close()
	web := httptest.NewServer(&relay{db: db})
	defer web.Close()

	const key = "gimhub:live:1:2:"
	const session = "abc"
	if err := db.Set(ctx, key+"session", session, time.Minute).Err(); err != nil {
		t.Fatal(err)
	}

	connect := func(auth string) *websocket.Conn {
		t.Helper()
		c, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(web.URL, "http")+"/live", nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Close() })
		if err := c.WriteJSON(map[string]string{"ticket": auth}); err != nil {
			t.Fatal(err)
		}
		c.SetReadDeadline(time.Now().Add(8 * time.Second))
		return c
	}

	serial := 0
	open := func(role string) *websocket.Conn {
		t.Helper()
		serial++
		auth := fmt.Sprintf("%064x", serial)
		raw, _ := json.Marshal(map[string]any{"group": 1, "member": 2, "session": session, "role": role})
		if err := db.Set(ctx, "gimhub:live:ticket:"+auth, raw, time.Minute).Err(); err != nil {
			t.Fatal(err)
		}
		return connect(auth)
	}
	expect := func(c *websocket.Conn, data []byte) {
		t.Helper()
		_, msg, err := c.ReadMessage()
		if err != nil || !bytes.Equal(msg, data) {
			t.Fatalf("want %q got %q (%v)", data, msg, err)
		}
	}

	viewer := open("watch")
	expect(viewer, waiting)
	if demand := db.Get(ctx, key+"demand").Val(); demand != session {
		t.Fatalf("wrong demand %q", demand)
	}
	if _, _, err := connect(fmt.Sprintf("%064x", serial)).ReadMessage(); err == nil {
		t.Fatal("reused ticket accepted")
	}

	publisher := open("publish")
	expect(publisher, viewerCount(1, true))
	var payload bytes.Buffer
	z := gzip.NewWriter(&payload)
	z.Write([]byte("{}"))
	z.Close()
	frame := func(kind byte) []byte {
		t.Helper()
		data := append([]byte{kind}, payload.Bytes()...)
		if err := publisher.WriteMessage(websocket.BinaryMessage, data); err != nil {
			t.Fatal(err)
		}
		return data
	}
	expect(viewer, frame(1))
	second := open("watch")
	expect(second, waiting)
	expect(publisher, viewerCount(2, true))
	expect(viewer, frame(0))
	snapshot := frame(1)
	expect(second, snapshot)
	expect(viewer, snapshot)
	second.Close()
	expect(publisher, viewerCount(1, false))
	viewer.Close()
	expect(publisher, viewerCount(0, false))
	for i := 0; i < 100 && db.Exists(ctx, key+"demand").Val() != 0; i++ {
		time.Sleep(10 * time.Millisecond)
	}
	if n, err := db.Exists(ctx, key+"demand").Result(); n != 0 || err != nil {
		t.Fatalf("demand after final viewer left: %d (%v)", n, err)
	}

	viewer = open("watch")
	expect(viewer, waiting)
	db.Set(ctx, key+"session", "new", time.Minute)
	expect(viewer, ended)
}
