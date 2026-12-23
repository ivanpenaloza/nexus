// Package accounts gives the apiserver a small user-and-password sign in for
// the Studio UI: people create an account, log in, and get a session token.
//
// It is a stopgap for deployments that have no identity provider yet. Accounts
// and sessions live in two tables of the metadata MySQL database, and four JSON
// endpoints are served on their own HTTP port:
//
//	POST /michelangelo.api.accounts/SignUp      {"user", "password"} -> {"user", "token"}
//	POST /michelangelo.api.accounts/LogIn       {"user", "password"} -> {"user", "token"}
//	POST /michelangelo.api.accounts/GetSession  {"token"}            -> {"user"}
//	POST /michelangelo.api.accounts/LogOut      {"token"}            -> {}
//
// Passwords are stored as salted PBKDF2-SHA256 hashes and session tokens as
// SHA-256 digests, so neither can be read back from the database.
//
// A session only tells the UI who is using it. It does not authenticate calls
// to the Michelangelo API: that is the job of package auth, which verifies
// bearer tokens from an OIDC provider.
//
// # Moving to single sign-on
//
// Nothing else depends on this package, so it is removed in three steps:
//
//  1. Configure apiserver.auth with the provider's OIDC issuer (see package
//     auth and docs/operator-guides/setup/authentication.md).
//  2. In the UI, replace the AccountStore that calls these endpoints with one
//     that starts the provider's sign-in redirect. The access screen only
//     talks to that interface.
//  3. Set accounts.enabled to false, then drop the ma_accounts and
//     ma_account_sessions tables.
package accounts
