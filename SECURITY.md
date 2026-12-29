# Security

Environment Control runs inside Home Assistant, and in a grow room the settings it changes reach real hardware. If
you find a way to break its security, please report it privately, as below.

## Supported versions

| Version | Security fixes |
| --- | --- |
| Latest stable release | Yes, in a new release |
| Betas (pre-releases) | Fixed in the next beta |
| Older stable releases | No: update to the latest |

There is no stable release yet. Until 1.0.0 every release is a beta, built from `main`, and a fix ships in the next
beta, so stay on the newest one.

## Reporting a vulnerability

Please don't open a public issue or pull request for a vulnerability. Use GitHub's private reporting instead: on this
repository's **Security** tab, select **Report a vulnerability**
([direct link](https://github.com/Er3Bu5/environment_control/security/advisories/new)). Only you and the
repository's maintainers can see the report.

Include what you can of:

- the version you run (such as 0.1.4b7) and your Home Assistant version,
- what an attacker can do, and what they need first: an admin login, any login, or only the ability to name an
  entity or set its state,
- the steps to reproduce it, or a proof of concept,
- whether it's already public anywhere.

Leave out your tokens, your Home Assistant's address and anything else that identifies your install.

## What to expect

This is a one-person project with no bug bounty, so the promises are small:

- an acknowledgement within 7 days,
- within 30 days, whether it's accepted and how serious it looks, then updates in the report until it's fixed,
- once the fix is released, a GitHub security advisory for it, crediting you unless you'd rather not be named.

Please give the fix a chance to ship before you publish the details.

## What counts

The security model:

- The panel's UI runs in a sandboxed frame with its own origin. It can't read your login, Home Assistant's page or
  your browser's storage, and its content security policy stops it fetching or loading anything. It reaches the host
  only over a private channel. A browser gives a page no way to rule out every outbound channel, so the limit of
  what a compromised frame could leak is what it is shown: the setup, the devices and entities Setup offers with
  their names, areas and states, and each zone's history and activity.
- Only a small host element talks to Home Assistant. It treats everything from the frame as untrusted, accepts a
  fixed list of messages and checks every write itself.
- The backend checks every command again, serves admins only, and never calls a service, sets a state or reaches
  the network.
- Releases are built by CI from the commit they're tagged on, only once the tests have passed on that exact content,
  and carry a build attestation.

A way around any of these is in scope: for example the frame reaching your login, Home Assistant's page, or
anything it isn't shown, the frame getting the host to write something outside its list or limits, a non-admin
using the panel or its commands, or an entity's name or state running as script in the panel.

Out of scope: a Home Assistant admin doing what an admin can already do in Home Assistant, problems in your own
automations, and problems in Home Assistant itself, the Marketplace, HACS or ESPHome, which belong with those
projects.
