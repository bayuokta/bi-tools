# Security Policy

> Ringkasan Bahasa Indonesia: laporkan kerentanan lewat **GitHub Security
> Advisories** (tautan di bawah), bukan lewat issue publik. Jangan sertakan
> kredensial, token, nama tenant/workspace, atau data pelanggan asli.

## Supported versions

| Version | Supported |
|---|---|
| 0.15.x (latest release) | Yes |
| Older releases | No — upgrade to the latest release first |

Security fixes are shipped in the next patch or minor release. Only the latest
published release is supported.

## Reporting a vulnerability

Use GitHub private vulnerability reporting:

**https://github.com/bayuokta/bi-tools/security/advisories/new**

Do **not** open a public issue, pull request, or discussion for a suspected
vulnerability.

Do **not** include any of the following in a report:

- real access tokens, refresh tokens, client secrets, or passwords;
- real tenant IDs, workspace names, dataset names, or report IDs;
- customer data or screenshots containing real values.

Use placeholders such as `<tenant>`, `<workspace>`, `<dataset>` and redact
screenshots.

## What to include

1. Affected version (`core/version.py` or the release tag).
2. Affected component: web server, CLI, sync program, screenshot capture, or
   analysis.
3. Steps to reproduce, with the smallest input that shows the problem.
4. Observed impact and what an attacker could reach.
5. Optional: a suggested fix or patch.

## What to expect

| Stage | Target |
|---|---|
| Acknowledgement of the report | 5 business days |
| Initial assessment (confirmed / not reproducible / out of scope) | 10 business days |
| Fix timeline | Depends on severity; communicated in the advisory |
| Public disclosure | Coordinated, after a fix or mitigation is available |

Credit is given in the advisory unless you ask to stay anonymous.

## Scope

**In scope**

- Code in this repository: `core/`, `server/`, `cli/`, `sync/`, `web/`.
- The local web server: session token handling, `Host`/`Origin` validation,
  path handling, and file endpoints.
- Credential and token handling, including the persistent token cache.
- Screenshot capture and embed token handling.
- Snapshot download, upload, and local caching.
- Restore and partition refresh paths that write to Power BI.

**Out of scope**

- Vulnerabilities in Microsoft Power BI, Fabric, Microsoft Graph, or Entra ID.
  Report those to Microsoft (https://www.microsoft.com/msrc).
- Vulnerabilities in Microsoft Analysis Services DLLs or other third-party
  components listed in `THIRD_PARTY_NOTICES.md`. Report those upstream.
- Issues that require an already-compromised machine, administrator access, or
  physical access.
- Social engineering, spam, and denial-of-service testing against Microsoft
  services.
- Missing hardening headers or configuration advice with no demonstrated impact.

## Safe harbor

If you act in good faith and follow this policy, we will not pursue legal action
or report you to law enforcement for your research. Good faith means:

- you access only the data needed to demonstrate the issue, and no more;
- you do not modify, delete, or exfiltrate data that is not yours;
- you do not degrade the service for other users;
- you give us reasonable time to fix the issue before public disclosure.

This safe harbor does not protect activity that violates applicable law or the
terms of any Microsoft service you use while testing.

## Related documents

- [`docs/SECURITY_AND_COMPLIANCE.md`](docs/SECURITY_AND_COMPLIANCE.md) — what the
  application reads, writes, and stores; authorization per feature; open risks.
- [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) — third-party components and
  their licenses.
- [`LICENSE`](LICENSE) — license for this repository.
