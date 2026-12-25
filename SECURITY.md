# Security Policy

## Supported Versions

Security fixes are applied to the latest `main` branch powering **[valoguess.fun](https://valoguess.fun)**.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately using **GitHub Private Vulnerability Reporting**:

1. Go to the **Security** tab on [Valoguess/valoguess-socket-server](https://github.com/Valoguess/valoguess-socket-server/security).
2. Click **Report a vulnerability**.
3. Include a clear description of the issue, steps to reproduce, potential impact, and any affected socket events, endpoints, or modules.

## Scope

Examples of issues we especially appreciate reports on:

- JWT/JWKS authentication or authorization bypasses (including `/admin/overview`)
- Secret game-state leaks (e.g. unrevealed Callouts keycards or opponent secret agents)
- Rate-limit bypasses, resource exhaustion, or DoS vectors
- Redis or PostgreSQL data exposure

## What to Expect

- We aim to acknowledge valid reports within **72 hours**.
- Please allow reasonable time to investigate and deploy a fix before disclosing publicly.
- For vulnerabilities in the Next.js web app (auth UI, Server Actions, `/admin`), please report them on [Valoguess/valoguess](https://github.com/Valoguess/valoguess/security).
