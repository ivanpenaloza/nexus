package accounts

import (
	"context"
	"database/sql"
	"os"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// TestMySQLStore runs against a real database when ACCOUNTS_TEST_MYSQL_DSN is
// set, for example "root:root@tcp(127.0.0.1:3306)/test?parseTime=true&loc=UTC".
func TestMySQLStore(t *testing.T) {
	dsn := os.Getenv("ACCOUNTS_TEST_MYSQL_DSN")
	if dsn == "" {
		t.Skip("ACCOUNTS_TEST_MYSQL_DSN is not set")
	}
	db, err := sql.Open("mysql", dsn)
	require.NoError(t, err)
	defer db.Close()
	ctx := context.Background()
	_, err = db.ExecContext(ctx, "DROP TABLE IF EXISTS ma_account_sessions, ma_accounts")
	require.NoError(t, err)

	store, err := NewMySQLStore(ctx, db)
	require.NoError(t, err)
	// Preparing the tables a second time, as every apiserver start does, is harmless.
	_, err = NewMySQLStore(ctx, db)
	require.NoError(t, err)

	account := Account{Key: "ana", User: "Ana", PasswordHash: "hash"}
	require.NoError(t, store.CreateAccount(ctx, account))
	assert.ErrorIs(t, store.CreateAccount(ctx, account), ErrUserTaken)

	found, err := store.GetAccount(ctx, "ana")
	require.NoError(t, err)
	assert.Equal(t, account, found)
	_, err = store.GetAccount(ctx, "nobody")
	assert.ErrorIs(t, err, ErrNotFound)

	now := time.Now()
	require.NoError(t, store.CreateSession(ctx, "live", "ana", now.Add(time.Hour)))
	fromSession, err := store.GetSession(ctx, "live", now)
	require.NoError(t, err)
	assert.Equal(t, "Ana", fromSession.User)
	_, err = store.GetSession(ctx, "live", now.Add(2*time.Hour))
	assert.ErrorIs(t, err, ErrNotFound)

	require.NoError(t, store.DeleteSession(ctx, "live"))
	_, err = store.GetSession(ctx, "live", now)
	assert.ErrorIs(t, err, ErrNotFound)
}
