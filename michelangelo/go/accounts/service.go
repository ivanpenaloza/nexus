package accounts

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"regexp"
	"strings"
	"time"
)

// Errors a Service returns for requests it refuses.
var (
	// ErrInvalidUser means the user is not 3 to 64 letters, digits, dots, dashes or underscores.
	ErrInvalidUser = errors.New("accounts: invalid user")
	// ErrInvalidPassword means the password is shorter or longer than allowed.
	ErrInvalidPassword = errors.New("accounts: invalid password")
	// ErrWrongCredentials means the user does not exist or the password does not match.
	ErrWrongCredentials = errors.New("accounts: wrong user or password")
	// ErrNoSession means the token is unknown or has expired.
	ErrNoSession = errors.New("accounts: no such session")
)

const (
	minPasswordLength = 8
	maxPasswordLength = 256
	tokenBytes        = 32
)

var userPattern = regexp.MustCompile(`^[A-Za-z0-9._-]{3,64}$`)

// Session is what a successful sign up or log in returns.
type Session struct {
	User  string
	Token string
}

// Service implements sign up, log in and sessions on a Store.
type Service struct {
	store Store
	ttl   time.Duration
	now   func() time.Time
	// decoyHash is checked when the user does not exist, so that an unknown
	// user takes as long to refuse as a wrong password.
	decoyHash string
}

// NewService returns a Service whose sessions last ttl.
func NewService(store Store, ttl time.Duration) (*Service, error) {
	decoy, err := hashPassword("decoy")
	if err != nil {
		return nil, err
	}
	return &Service{store: store, ttl: ttl, now: time.Now, decoyHash: decoy}, nil
}

// SignUp creates an account and logs it in.
func (s *Service) SignUp(ctx context.Context, user, password string) (Session, error) {
	user = strings.TrimSpace(user)
	if !userPattern.MatchString(user) {
		return Session{}, ErrInvalidUser
	}
	if len(password) < minPasswordLength || len(password) > maxPasswordLength {
		return Session{}, ErrInvalidPassword
	}
	hash, err := hashPassword(password)
	if err != nil {
		return Session{}, err
	}
	account := Account{Key: strings.ToLower(user), User: user, PasswordHash: hash}
	if err := s.store.CreateAccount(ctx, account); err != nil {
		return Session{}, err
	}
	return s.open(ctx, account)
}

// LogIn checks a password and opens a session.
func (s *Service) LogIn(ctx context.Context, user, password string) (Session, error) {
	account, err := s.store.GetAccount(ctx, strings.ToLower(strings.TrimSpace(user)))
	if errors.Is(err, ErrNotFound) {
		checkPassword(s.decoyHash, password)
		return Session{}, ErrWrongCredentials
	}
	if err != nil {
		return Session{}, err
	}
	if len(password) > maxPasswordLength || !checkPassword(account.PasswordHash, password) {
		return Session{}, ErrWrongCredentials
	}
	return s.open(ctx, account)
}

// Resume returns the user of a session token that is still valid.
func (s *Service) Resume(ctx context.Context, token string) (string, error) {
	if token == "" {
		return "", ErrNoSession
	}
	account, err := s.store.GetSession(ctx, digest(token), s.now())
	if errors.Is(err, ErrNotFound) {
		return "", ErrNoSession
	}
	return account.User, err
}

// LogOut ends a session. An unknown token is not an error.
func (s *Service) LogOut(ctx context.Context, token string) error {
	if token == "" {
		return nil
	}
	return s.store.DeleteSession(ctx, digest(token))
}

func (s *Service) open(ctx context.Context, account Account) (Session, error) {
	raw := make([]byte, tokenBytes)
	if _, err := rand.Read(raw); err != nil {
		return Session{}, err
	}
	token := base64.RawURLEncoding.EncodeToString(raw)
	if err := s.store.CreateSession(ctx, digest(token), account.Key, s.now().Add(s.ttl)); err != nil {
		return Session{}, err
	}
	return Session{User: account.User, Token: token}, nil
}

// digest is what is stored for a token, so a copy of the table cannot be used to sign in.
func digest(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}
