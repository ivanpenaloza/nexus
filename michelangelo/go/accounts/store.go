package accounts

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"github.com/go-sql-driver/mysql"
)

// Errors a Store returns for the cases callers handle.
var (
	// ErrUserTaken means an account with that user already exists.
	ErrUserTaken = errors.New("accounts: user already exists")
	// ErrNotFound means there is no such account or session.
	ErrNotFound = errors.New("accounts: not found")
)

// Account is one person's sign in.
type Account struct {
	// Key is the user in lower case; it is what makes an account unique.
	Key string
	// User is the name as the person typed it.
	User string
	// PasswordHash is the output of hashPassword.
	PasswordHash string
}

// Store keeps accounts and sessions.
type Store interface {
	CreateAccount(ctx context.Context, account Account) error
	GetAccount(ctx context.Context, key string) (Account, error)
	CreateSession(ctx context.Context, tokenDigest, key string, expires time.Time) error
	// GetSession returns the account of a session that has not expired.
	GetSession(ctx context.Context, tokenDigest string, now time.Time) (Account, error)
	DeleteSession(ctx context.Context, tokenDigest string) error
}

const mysqlDuplicateEntry = 1062

var schemaStatements = []string{
	`CREATE TABLE IF NOT EXISTS ma_accounts (
		user_key      VARCHAR(64)  NOT NULL PRIMARY KEY,
		user_name     VARCHAR(64)  NOT NULL,
		password_hash VARCHAR(255) NOT NULL,
		created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
	)`,
	`CREATE TABLE IF NOT EXISTS ma_account_sessions (
		token_digest CHAR(64)    NOT NULL PRIMARY KEY,
		user_key     VARCHAR(64) NOT NULL,
		expires_at   DATETIME    NOT NULL,
		INDEX ma_account_sessions_expires (expires_at)
	)`,
}

type mysqlStore struct {
	db *sql.DB
}

// NewMySQLStore creates the tables if they are missing and returns a Store on db.
func NewMySQLStore(ctx context.Context, db *sql.DB) (Store, error) {
	for _, statement := range schemaStatements {
		if _, err := db.ExecContext(ctx, statement); err != nil {
			return nil, err
		}
	}
	return &mysqlStore{db: db}, nil
}

func (s *mysqlStore) CreateAccount(ctx context.Context, account Account) error {
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO ma_accounts (user_key, user_name, password_hash) VALUES (?, ?, ?)`,
		account.Key, account.User, account.PasswordHash)
	var mysqlErr *mysql.MySQLError
	if errors.As(err, &mysqlErr) && mysqlErr.Number == mysqlDuplicateEntry {
		return ErrUserTaken
	}
	return err
}

func (s *mysqlStore) GetAccount(ctx context.Context, key string) (Account, error) {
	return scanAccount(s.db.QueryRowContext(ctx,
		`SELECT user_key, user_name, password_hash FROM ma_accounts WHERE user_key = ?`, key))
}

func (s *mysqlStore) CreateSession(ctx context.Context, tokenDigest, key string, expires time.Time) error {
	// Expired sessions are cleared here so the table does not grow without bound.
	if _, err := s.db.ExecContext(ctx,
		`DELETE FROM ma_account_sessions WHERE expires_at < ?`, time.Now().UTC()); err != nil {
		return err
	}
	_, err := s.db.ExecContext(ctx,
		`INSERT INTO ma_account_sessions (token_digest, user_key, expires_at) VALUES (?, ?, ?)`,
		tokenDigest, key, expires.UTC())
	return err
}

func (s *mysqlStore) GetSession(ctx context.Context, tokenDigest string, now time.Time) (Account, error) {
	return scanAccount(s.db.QueryRowContext(ctx,
		`SELECT a.user_key, a.user_name, a.password_hash
		   FROM ma_account_sessions s JOIN ma_accounts a ON a.user_key = s.user_key
		  WHERE s.token_digest = ? AND s.expires_at > ?`, tokenDigest, now.UTC()))
}

func (s *mysqlStore) DeleteSession(ctx context.Context, tokenDigest string) error {
	_, err := s.db.ExecContext(ctx,
		`DELETE FROM ma_account_sessions WHERE token_digest = ?`, tokenDigest)
	return err
}

func scanAccount(row *sql.Row) (Account, error) {
	account := Account{}
	err := row.Scan(&account.Key, &account.User, &account.PasswordHash)
	if errors.Is(err, sql.ErrNoRows) {
		return Account{}, ErrNotFound
	}
	return account, err
}
