// A real FTP server on localhost, serving a temp directory. Plain FTP, because
// the point is to exercise the adapter and the guards, not TLS.
//
// The server is @electerm/ftp-srv, a maintained fork of ftp-srv. The original
// ftp-srv has not had a release since 2023 and drags in `ip` (an advisory with
// no fixed version), `bunyan` and an old `uuid`; the fork has the same API and
// none of those dependencies.

import { FtpSrv, FileSystem } from "@electerm/ftp-srv";

import { freePort } from "./free-port.mjs";

// The fork's FileSystem still builds its initial `cwd` by running it through
// node's platform `path` module (dist/esm/fs.js). On Windows that module is
// path.win32, whose normalize() rewrites "/" to "\", so a server constructed
// with `cwd: "/home/tester"` would report PWD as "\home\tester" instead of the
// posix path the FTP wire format requires. Setting `.cwd` directly after
// construction bypasses that normalization; every other FileSystem method
// already keeps `cwd` posix-formatted from then on (see chdir in fs.js).

// `cwd` is the directory PWD reports after login, relative to `root`. The
// server defaults it to "/" when undefined. A test sets it to prove a client
// expanded "~" from PWD rather than assuming a root.
export async function startFtpServer({ root, user = "tester", password = "secret", cwd }) {
  const port = await freePort();
  const server = new FtpSrv({
    url: `ftp://127.0.0.1:${port}`,
    anonymous: false,
    // Without an explicit pasv_url, the server can't tell clients where to
    // reach passive-mode data connections on Windows, and transfers hang
    // instead of failing outright.
    pasv_url: "127.0.0.1",
    // On by default, this adds SIGTERM/SIGINT/SIGQUIT listeners to `process`
    // for every server and never removes them on close(). Each test starts its
    // own server, so they would pile up past Node's listener cap.
    endOnProcessSignal: false,
  });

  server.on("login", ({ username, password: given, connection }, resolve, reject) => {
    if (username !== user || given !== password) return reject(new Error("Bad credentials"));
    if (cwd === undefined) return resolve({ root });
    const fs = new FileSystem(connection, { root });
    fs.cwd = cwd;
    return resolve({ fs });
  });

  await server.listen();
  return {
    port,
    async close() {
      await server.close();
    },
  };
}
