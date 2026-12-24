# Security

## Reporting a vulnerability

Please do not report vulnerabilities in a public issue. On GitHub, use “Report a vulnerability” in the “Security” tab, or write to kontakt@wolfiku.de, in English or German.

It helps to include:

- the program and version, from the output of `sudo srt status` or the short name of the app
- steps that show the problem
- what someone could achieve with it

Do not send real passwords, recovery keys or contents.

## Supported versions

Only the latest version receives security fixes.

## Known limits

Secure Rust is a beta, and nobody independent has reviewed the encryption yet. The [security model](docs/en/SECURITY-MODEL.md) describes what it is meant to protect against and what not. It is known that a fully compromised server can deliver modified program code. That is not a vulnerability in this sense.
