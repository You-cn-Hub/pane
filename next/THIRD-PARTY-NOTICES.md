# Pane Next · A2A runtime dependencies

The preview includes the unmodified official [A2A JavaScript SDK](https://github.com/a2aproject/a2a-js) 1.3.0 under Apache-2.0. Its full license is in `node_modules/@a2a-js/sdk/LICENSE`. The published 1.3.0 package has no separate NOTICE file.

The SDK depends on [jose](https://github.com/panva/jose) 6.3.1, copyright (c) 2018 Filip Skokan, under MIT. Its copyright and license are in `node_modules/jose/LICENSE.md`.

Pane uses the client JSON-RPC transport and A2A v1 message types. No optional SDK transport, database or Express peer is required.

The optional read-only IMAP integration uses ImapFlow 2.15.2 (MIT). See node_modules/imapflow/LICENSE.txt and the license files shipped with its dependencies.
