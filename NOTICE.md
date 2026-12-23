# PalsProxy licensing and attribution

Copyright (c) 2026 PalsProxy contributors

Unless otherwise indicated, original PalsProxy source code and documentation are available under the MIT License in LICENSE. Third-party code, generated materials derived from third-party works, and bundled assets retain their own terms and notices. Preserve the applicable notices when redistributing.

Source repository: https://github.com/Revolution1/palsproxy

## Country database

The unmodified server-country-ipv4.mmdb from [sapics/ip-location-db](https://github.com/sapics/ip-location-db) is distributed under the [Open Data Commons Public Domain Dedication and License 1.0](https://opendatacommons.org/licenses/pddl/1-0/). The Worker Data module apps/worker/src/geoip/server-country-ipv4.bin contains the 2026-12-23 IPv4 snapshot, SHA-256 `160d733ce6bed680c82f69831b18e9bdc4d94fbe3afbaa6a284f0888c492fae2`.

## Agent

The standard PalsProxy Agent links GPL-covered components, including SagerNet sing and Mieru. The combined executable is distributed under the GNU General Public License version 3 or later. The MIT grant remains available for original PalsProxy files when used separately. See apps/agent/COPYING in the repository or COPYING in the Agent distribution for the GPL text.

Agent distributions include SOURCE.md with instructions for obtaining and rebuilding the corresponding source. Keep the matching palsproxy-agent-source.tar.gz available alongside the binaries. Local changes to third-party modules are described in apps/agent/third_party/LOCAL-PATCHES.md. The license index is docs/third-party/NOTICE.txt in the repository and third-party/NOTICE.txt in Agent archives.

## Web, Worker and shared contracts

The Mieru traffic-pattern descriptor in packages/contracts/src/generated/mieru-pattern.ts is derived from Mieru v3.39.0, pkg/appctl/proto/base.proto (Copyright (C) 2024 mieru authors), under GPL-3.0-or-later. Its license is preserved in packages/contracts/src/generated/mieru-pattern-LICENSE. The web and Worker builds use this descriptor. When distributing builds containing GPL-covered material, observe the applicable GPL terms, including making the matching source available.

Web builds include /licenses.txt with the project license, the Mieru license and notices for UIArc, Octicons and JavaScript dependencies.

The client identification icons come from Sub-Store Front-End and retain its GPL-3.0 license. See apps/web/public/client-icons/NOTICE.txt and LICENSE.txt in that directory for attribution, the upstream revision and the license text. These files are also served under /client-icons/.
