#!/usr/bin/env node
import process from "node:process";
// src/cli.ts
var plain = !process.stdout.isTTY && process.env.NO_COLOR === void 0;
if (plain) process.env.NO_COLOR = "1";
var { main } = await import("./main-DkbzWbVn.js");
if (plain) delete process.env.NO_COLOR;
await main(process.argv.slice(2));
export {};
