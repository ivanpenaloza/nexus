package accounts

import (
	"time"

	"go.uber.org/config"
)

const (
	configKey         = "accounts"
	defaultPort       = 15567
	defaultSessionTTL = 12 * time.Hour
)

// Config switches the accounts endpoints on and says where they listen.
type Config struct {
	// Enabled starts the HTTP server. Off by default.
	Enabled bool `yaml:"enabled"`
	// Host is the address to listen on.
	Host string `yaml:"host"`
	// Port is the HTTP port. It is separate from the apiserver's gRPC port.
	Port int `yaml:"port"`
	// SessionTTL is how long a log in lasts.
	SessionTTL time.Duration `yaml:"sessionTTL"`
}

// NewConfig reads the "accounts" section of the apiserver configuration.
func NewConfig(provider config.Provider) (Config, error) {
	conf := Config{}
	if err := provider.Get(configKey).Populate(&conf); err != nil {
		return Config{}, err
	}
	if conf.Port == 0 {
		conf.Port = defaultPort
	}
	if conf.SessionTTL <= 0 {
		conf.SessionTTL = defaultSessionTTL
	}
	return conf, nil
}
