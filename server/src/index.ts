import express, { type Request, type Response } from "express";
// import os from "os";

import { networkInterfaces } from "os";

const nets = networkInterfaces();

import os from "node:os";

function getLocalIp() {
  const nets = os.networkInterfaces();
  const results = Object.create(null);

  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      const familyV4Value = typeof net.family === "string" ? "IPv4" : 4;

      if (net.family === familyV4Value && !net.internal) {
        if (!results[name]) {
          results[name] = [];
        }

        results[name].push(net.address);
      }
    }
  }

  // return results["en0"][0];
  return results;
}

console.log("Local IP: ", getLocalIp());

const PORT = 3000;

const app = express();

app.get("/", (req: Request, res: Response): void => {
  res.send("Hello World");
});

app.listen(3000, () => {
  console.log(`Server is running on PORT: http://localhost:${PORT}`);
});
