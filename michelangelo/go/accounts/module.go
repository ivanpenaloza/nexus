package accounts

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net"
	"net/http"
	"time"

	_ "github.com/go-sql-driver/mysql" // registers the "mysql" database/sql driver
	"go.uber.org/fx"
	"go.uber.org/zap"

	baseconfig "github.com/michelangelo-ai/michelangelo/go/base/config"
)

// Module serves the accounts endpoints from the apiserver process when
// accounts.enabled is set. It uses the same MySQL database as metadata storage.
var Module = fx.Options(
	fx.Provide(NewConfig),
	fx.Invoke(start),
)

func start(lc fx.Lifecycle, conf Config, mysqlConfig baseconfig.MySQLConfig, logger *zap.Logger) error {
	if !conf.Enabled {
		return nil
	}
	if mysqlConfig.Host == "" || mysqlConfig.Database == "" {
		return errors.New("accounts are enabled but the mysql configuration has no host or database")
	}
	db, err := sql.Open("mysql", fmt.Sprintf("%s:%s@tcp(%s:%d)/%s?parseTime=true&loc=UTC",
		mysqlConfig.User, mysqlConfig.Password, mysqlConfig.Host, mysqlConfig.Port, mysqlConfig.Database))
	if err != nil {
		return err
	}
	db.SetMaxOpenConns(5)
	db.SetConnMaxLifetime(5 * time.Minute)

	server := &http.Server{ReadHeaderTimeout: 5 * time.Second}
	lc.Append(fx.Hook{
		OnStart: func(ctx context.Context) error {
			store, err := NewMySQLStore(ctx, db)
			if err != nil {
				return fmt.Errorf("accounts: preparing tables: %w", err)
			}
			service, err := NewService(store, conf.SessionTTL)
			if err != nil {
				return err
			}
			server.Handler = NewHandler(service, logger)
			listener, err := net.Listen("tcp", fmt.Sprintf("%s:%d", conf.Host, conf.Port))
			if err != nil {
				return err
			}
			logger.Info("accounts endpoints listening", zap.String("address", listener.Addr().String()))
			go func() {
				if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
					logger.Error("accounts server stopped", zap.Error(err))
				}
			}()
			return nil
		},
		OnStop: func(ctx context.Context) error {
			err := server.Shutdown(ctx)
			return errors.Join(err, db.Close())
		},
	})
	return nil
}
