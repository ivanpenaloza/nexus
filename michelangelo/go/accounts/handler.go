package accounts

import (
	"encoding/json"
	"errors"
	"net/http"

	"go.uber.org/zap"
)

// PathPrefix is where the endpoints are served. It sits under the same
// "/michelangelo.api." prefix as the API so the same routing reaches it.
const PathPrefix = "/michelangelo.api.accounts/"

const maxBodyBytes = 4 << 10

type request struct {
	User     string `json:"user"`
	Password string `json:"password"`
	Token    string `json:"token"`
}

type response struct {
	User  string `json:"user,omitempty"`
	Token string `json:"token,omitempty"`
	Error string `json:"error,omitempty"`
}

// NewHandler serves the four accounts endpoints as JSON over POST.
func NewHandler(service *Service, logger *zap.Logger) http.Handler {
	mux := http.NewServeMux()
	handle := func(name string, call func(*http.Request, request) (response, error)) {
		mux.HandleFunc("POST "+PathPrefix+name, func(w http.ResponseWriter, r *http.Request) {
			var req request
			if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBodyBytes)).Decode(&req); err != nil {
				write(w, http.StatusBadRequest, response{Error: "bad-request"})
				return
			}
			res, err := call(r, req)
			if err != nil {
				status, code := classify(err)
				if status == http.StatusInternalServerError {
					logger.Error("accounts request failed", zap.String("endpoint", name), zap.Error(err))
				}
				write(w, status, response{Error: code})
				return
			}
			write(w, http.StatusOK, res)
		})
	}

	handle("SignUp", func(r *http.Request, req request) (response, error) {
		session, err := service.SignUp(r.Context(), req.User, req.Password)
		return response{User: session.User, Token: session.Token}, err
	})
	handle("LogIn", func(r *http.Request, req request) (response, error) {
		session, err := service.LogIn(r.Context(), req.User, req.Password)
		return response{User: session.User, Token: session.Token}, err
	})
	handle("GetSession", func(r *http.Request, req request) (response, error) {
		user, err := service.Resume(r.Context(), req.Token)
		return response{User: user}, err
	})
	handle("LogOut", func(r *http.Request, req request) (response, error) {
		return response{}, service.LogOut(r.Context(), req.Token)
	})
	return mux
}

// classify maps a Service error to an HTTP status and the code the UI reads.
func classify(err error) (int, string) {
	switch {
	case errors.Is(err, ErrInvalidUser):
		return http.StatusBadRequest, "invalid-user"
	case errors.Is(err, ErrInvalidPassword):
		return http.StatusBadRequest, "invalid-password"
	case errors.Is(err, ErrUserTaken):
		return http.StatusConflict, "user-taken"
	case errors.Is(err, ErrWrongCredentials):
		return http.StatusUnauthorized, "wrong-credentials"
	case errors.Is(err, ErrNoSession):
		return http.StatusUnauthorized, "no-session"
	default:
		return http.StatusInternalServerError, "internal"
	}
}

func write(w http.ResponseWriter, status int, body response) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
