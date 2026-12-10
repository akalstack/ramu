import { n as readTranscript } from "./transcriptQueries-17RxEDjc.js";
import { parentPort, workerData } from "node:worker_threads";
import { DatabaseSync } from "node:sqlite";
// src/agent/transcriptWorker.ts
var port = parentPort;
var db = new DatabaseSync(workerData.path, { readOnly: true });
db.exec("PRAGMA busy_timeout = 2000");
port.on("message", (request) => {
	if (request === "close") {
		db.close();
		port.close();
		return;
	}
	let answer;
	try {
		db.exec("BEGIN");
		try {
			answer = {
				id: request.id,
				read: readTranscript(db, request.job)
			};
		} finally {
			db.exec("COMMIT");
		}
	} catch (error) {
		answer = {
			id: request.id,
			error: error instanceof Error ? error.message : String(error)
		};
	}
	port.postMessage(answer);
});
export {};
