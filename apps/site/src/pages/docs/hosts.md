---
layout: ../../layouts/docs.astro
title: Hosts
description: Run Ramu's agents on another computer or a headless server and use them from your desktop and phone.
---

# Hosts

A **host** is a computer that runs Ramu's workspace server: your agents, terminals, Git and history live there. The desktop app runs one for you. Another computer, a server or your phone can connect to it, and one desktop can connect to many hosts.

## Who can reach a host

**Settings → Hosts and phones → Reachable from** is one choice:

- **This computer:** only this computer uses it.
- **This network:** paired phones and computers on your network or VPN connect. Use it on a network you trust.
- **Anywhere:** the same, plus **Ramu Link**, an encrypted relay, so paired devices connect from any network.

## A headless server

With Node.js 26:

```sh
npx --allow-scripts=node-pty,esbuild @akalstack/ramu serve --listen 0.0.0.0:7788 --private-network
npx @akalstack/ramu pair
```

`ramu pair` prints a code to pair a desktop or phone. To keep it running as a service, install it with `npm install --global --allow-scripts=node-pty,esbuild @akalstack/ramu`, then run `ramu up`.

Read [remote access](https://github.com/akalstack/ramu/blob/main/docs/security-model.md#remote-access) before opening a host to the network.

Full guide: [Remote hosts](https://github.com/akalstack/ramu/blob/main/docs/guide/remote-hosts.md).
