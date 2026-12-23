package accounts

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"go.uber.org/zap"
)

// memoryStore is a Store for tests.
type memoryStore struct {
	mu       sync.Mutex
	accounts map[string]Account
	sessions map[string]memorySession
}

type memorySession struct {
	key     string
	expires time.Time
}

func newMemoryStore() *memoryStore {
	return &memoryStore{accounts: map[string]Account{}, sessions: map[string]memorySession{}}
}

func (m *memoryStore) CreateAccount(_ context.Context, account Account) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, taken := m.accounts[account.Key]; taken {
		return ErrUserTaken
	}
	m.accounts[account.Key] = account
	return nil
}

func (m *memoryStore) GetAccount(_ context.Context, key string) (Account, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	account, ok := m.accounts[key]
	if !ok {
		return Account{}, ErrNotFound
	}
	return account, nil
}

func (m *memoryStore) CreateSession(_ context.Context, tokenDigest, key string, expires time.Time) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sessions[tokenDigest] = memorySession{key: key, expires: expires}
	return nil
}

func (m *memoryStore) GetSession(_ context.Context, tokenDigest string, now time.Time) (Account, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	session, ok := m.sessions[tokenDigest]
	if !ok || !session.expires.After(now) {
		return Account{}, ErrNotFound
	}
	return m.accounts[session.key], nil
}

func (m *memoryStore) DeleteSession(_ context.Context, tokenDigest string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.sessions, tokenDigest)
	return nil
}

func newTestService(t *testing.T) (*Service, *memoryStore) {
	t.Helper()
	store := newMemoryStore()
	service, err := NewService(store, time.Hour)
	require.NoError(t, err)
	return service, store
}

func TestSignUpThenLogIn(t *testing.T) {
	service, _ := newTestService(t)
	ctx := context.Background()

	created, err := service.SignUp(ctx, "Ana", "long-enough")
	require.NoError(t, err)
	assert.Equal(t, "Ana", created.User)

	// The user is matched whatever its letter case.
	session, err := service.LogIn(ctx, "ana", "long-enough")
	require.NoError(t, err)
	assert.NotEqual(t, created.Token, session.Token)

	user, err := service.Resume(ctx, session.Token)
	require.NoError(t, err)
	assert.Equal(t, "Ana", user)
}

func TestSignUpRefusals(t *testing.T) {
	service, _ := newTestService(t)
	ctx := context.Background()
	_, err := service.SignUp(ctx, "ana", "long-enough")
	require.NoError(t, err)

	_, err = service.SignUp(ctx, "ANA", "another-password")
	assert.ErrorIs(t, err, ErrUserTaken)
	_, err = service.SignUp(ctx, "a b", "long-enough")
	assert.ErrorIs(t, err, ErrInvalidUser)
	_, err = service.SignUp(ctx, "bob", "short")
	assert.ErrorIs(t, err, ErrInvalidPassword)
}

func TestLogInGivesOneAnswerForUnknownUserAndWrongPassword(t *testing.T) {
	service, _ := newTestService(t)
	ctx := context.Background()
	_, err := service.SignUp(ctx, "ana", "long-enough")
	require.NoError(t, err)

	_, wrongPassword := service.LogIn(ctx, "ana", "not-the-one")
	_, unknownUser := service.LogIn(ctx, "nobody", "long-enough")
	assert.ErrorIs(t, wrongPassword, ErrWrongCredentials)
	assert.ErrorIs(t, unknownUser, ErrWrongCredentials)
}

func TestNeitherPasswordNorTokenIsStored(t *testing.T) {
	service, store := newTestService(t)
	session, err := service.SignUp(context.Background(), "ana", "long-enough")
	require.NoError(t, err)

	assert.NotContains(t, store.accounts["ana"].PasswordHash, "long-enough")
	assert.NotContains(t, store.sessions, session.Token)
}

func TestSessionsEnd(t *testing.T) {
	service, _ := newTestService(t)
	ctx := context.Background()
	session, err := service.SignUp(ctx, "ana", "long-enough")
	require.NoError(t, err)

	// A session stops working once its time is up.
	service.now = func() time.Time { return time.Now().Add(2 * time.Hour) }
	_, err = service.Resume(ctx, session.Token)
	assert.ErrorIs(t, err, ErrNoSession)

	// And as soon as the person logs out.
	service.now = time.Now
	require.NoError(t, service.LogOut(ctx, session.Token))
	_, err = service.Resume(ctx, session.Token)
	assert.ErrorIs(t, err, ErrNoSession)
}

func TestHandler(t *testing.T) {
	service, _ := newTestService(t)
	server := httptest.NewServer(NewHandler(service, zap.NewNop()))
	defer server.Close()

	post := func(endpoint string, body request) (int, response) {
		t.Helper()
		payload, err := json.Marshal(body)
		require.NoError(t, err)
		res, err := http.Post(server.URL+PathPrefix+endpoint, "application/json", bytes.NewReader(payload))
		require.NoError(t, err)
		defer res.Body.Close()
		var decoded response
		require.NoError(t, json.NewDecoder(res.Body).Decode(&decoded))
		return res.StatusCode, decoded
	}

	status, created := post("SignUp", request{User: "ana", Password: "long-enough"})
	assert.Equal(t, http.StatusOK, status)
	assert.NotEmpty(t, created.Token)

	status, taken := post("SignUp", request{User: "ana", Password: "long-enough"})
	assert.Equal(t, http.StatusConflict, status)
	assert.Equal(t, "user-taken", taken.Error)

	status, refused := post("LogIn", request{User: "ana", Password: "not-the-one"})
	assert.Equal(t, http.StatusUnauthorized, status)
	assert.Equal(t, "wrong-credentials", refused.Error)

	status, resumed := post("GetSession", request{Token: created.Token})
	assert.Equal(t, http.StatusOK, status)
	assert.Equal(t, "ana", resumed.User)

	status, _ = post("LogOut", request{Token: created.Token})
	assert.Equal(t, http.StatusOK, status)
	status, _ = post("GetSession", request{Token: created.Token})
	assert.Equal(t, http.StatusUnauthorized, status)

	res, err := http.Get(server.URL + PathPrefix + "LogIn")
	require.NoError(t, err)
	res.Body.Close()
	assert.Equal(t, http.StatusMethodNotAllowed, res.StatusCode)
}
