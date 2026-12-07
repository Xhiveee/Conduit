package main

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestModelContextWindowSelectsExactModel(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprint(w, `{"data":[{"id":"other","context_length":1000},{"id":"m2","max_model_len":32768}]}`)
	}))
	defer srv.Close()
	got := modelContextWindow(context.Background(), AISettings{BaseURL: srv.URL + "/v1", Model: "m2"})
	if got != 32768 {
		t.Fatalf("context window = %d, want 32768", got)
	}
}

func TestModelContextWindowUnknownInvalidAndFailed(t *testing.T) {
	bodies := map[string]struct {
		code int
		body string
	}{
		"unknown":  {http.StatusOK, `{"data":[{"id":"other","context_length":1000}]}`},
		"invalid":  {http.StatusOK, `{not json`},
		"failed":   {http.StatusInternalServerError, `{"data":[{"id":"m","context_length":1000}]}`},
		"no-field": {http.StatusOK, `{"data":[{"id":"m"}]}`},
	}
	for name, c := range bodies {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.WriteHeader(c.code)
			fmt.Fprint(w, c.body)
		}))
		got := modelContextWindow(context.Background(), AISettings{BaseURL: srv.URL + "/v1", Model: "m"})
		srv.Close()
		if got != 0 {
			t.Fatalf("%s: context window = %d, want 0", name, got)
		}
	}
}

func TestModelContextWindowDoesNotFollowRedirects(t *testing.T) {
	var other atomic.Int32
	third := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		other.Add(1)
		fmt.Fprint(w, `{"data":[{"id":"m","context_length":1000}]}`)
	}))
	defer third.Close()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, third.URL+"/models", http.StatusFound)
	}))
	defer srv.Close()
	got := modelContextWindow(context.Background(), AISettings{BaseURL: srv.URL + "/v1", Model: "m"})
	if got != 0 || other.Load() != 0 {
		t.Fatalf("context window = %d, redirected hits = %d; want 0 and 0", got, other.Load())
	}
}

func TestDocumentedContextWindow(t *testing.T) {
	cases := []struct {
		base, model string
		want        int
	}{
		{"https://api.openai.com/v1", "gpt-4.1", 1047576},
		{"https://api.openai.com/v1", "gpt-4.1-2025-04-14", 1047576},
		{"https://api.openai.com/v1", "gpt-4o", 0},
		{"https://api.openai.com.evil.example/v1", "gpt-4.1", 0},
		{"http://127.0.0.1:1/v1", "gpt-4.1", 0},
	}
	for _, c := range cases {
		if got := documentedContextWindow(c.base, c.model); got != c.want {
			t.Fatalf("documentedContextWindow(%q, %q) = %d, want %d", c.base, c.model, got, c.want)
		}
	}
}

func TestReadOnlyAllowlistAndGuard(t *testing.T) {
	t.Setenv("CONDUIT_DATA_DIR", t.TempDir())
	s, err := NewStore()
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"list_hosts", "list_sessions", "read_screen", "list_keys", "list_themes"} {
		if !readOnlyTool(name) {
			t.Fatalf("%s should be allowed in read-only mode", name)
		}
	}
	for _, name := range []string{"run_command", "send_keys", "connect", "add_host", "update_settings"} {
		if readOnlyTool(name) {
			t.Fatalf("%s must not be allowed in read-only mode", name)
		}
	}
	for _, tool := range agentToolsFor(true) {
		if !readOnlyTool(tool.Function.Name) {
			t.Fatalf("read-only tool list contains %s", tool.Function.Name)
		}
	}
	a := &Agent{app: &App{store: s}}
	if a.readOnlyBlocked("run_command", false) {
		t.Fatal("full mode guard must not block without read-only setting")
	}
	st := s.GetSettings()
	st.AI.ReadOnly = true
	if err := s.SaveSettings(st); err != nil {
		t.Fatal(err)
	}
	if !a.readOnlyBlocked("run_command", false) {
		t.Fatal("store read-only setting must block write tools after a mode change")
	}
	if a.readOnlyBlocked("list_hosts", false) {
		t.Fatal("read-only tools must stay allowed")
	}
}

func TestExecToolRejectsWriteToolInReadOnlyMode(t *testing.T) {
	t.Setenv("CONDUIT_DATA_DIR", t.TempDir())
	s, err := NewStore()
	if err != nil {
		t.Fatal(err)
	}
	cs, err := NewChatStore()
	if err != nil {
		t.Fatal(err)
	}
	chat, err := cs.Create("")
	if err != nil {
		t.Fatal(err)
	}
	a := &Agent{app: &App{store: s, chats: cs, emitFn: func(string, ...interface{}) {}}}
	call := llmToolCall{ID: "call-1", Type: "function"}
	call.Function.Name = "add_host"
	call.Function.Arguments = `{"name":"x","address":"203.0.113.9","user":"root"}`
	got := a.execTool(context.Background(), chat.ID, call, true)
	if !strings.HasPrefix(got, "error:") {
		t.Fatalf("result = %q, want read-only rejection", got)
	}
	if n := len(s.ListHosts()); n != 0 {
		t.Fatalf("hosts after rejected add_host = %d, want 0", n)
	}
	c, ok := cs.Get(chat.ID)
	if !ok {
		t.Fatal("chat missing")
	}
	rejected := false
	for _, e := range c.Log {
		if e.Kind == "tool" && e.CallID == "call-1" && e.Status == "rejected" {
			rejected = true
		}
	}
	if !rejected {
		t.Fatal("rejected status not recorded in chat log")
	}
}
