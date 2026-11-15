package control

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestOrigin(t *testing.T) {
	for _, raw := range []string{"https://panel.example", "https://panel.example/", "https://panel.example:8443"} {
		if _, err := Origin(raw, false); err != nil {
			t.Fatal(err)
		}
	}
	for _, raw := range []string{"http://panel.example", "http://localhost:8788", "https://user:secret@panel.example", "https://panel.example/path", "https://panel.example?token=secret", "https://panel.example#fragment", "ftp://panel.example"} {
		if _, err := Origin(raw, true); err == nil {
			t.Errorf("accepted %q", raw)
		}
	}
	if _, err := Origin("http://127.0.0.1:8788", false); err == nil {
		t.Fatal("implicit local HTTP")
	}
	for _, raw := range []string{"http://127.0.0.1:8788", "http://[::1]:8788"} {
		if _, err := Origin(raw, true); err != nil {
			t.Fatal(err)
		}
	}
}

func TestClientRejectsRedirect(t *testing.T) {
	reached := make(chan bool, 1)
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached <- true }))
	defer target.Close()
	source := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, target.URL, http.StatusTemporaryRedirect)
	}))
	defer source.Close()
	client := Client()
	defer client.CloseIdleConnections()
	request, _ := http.NewRequest(http.MethodGet, source.URL, nil)
	request.Header.Set("Authorization", "Bearer synthetic-machine-token")
	response, err := client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusTemporaryRedirect {
		t.Fatal(response.StatusCode)
	}
	select {
	case <-reached:
		t.Fatal("followed redirect")
	default:
	}
}
