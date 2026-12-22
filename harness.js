delete process.env.DATABASE_URL;
delete process.env.RENDER;
delete process.env.ADMIN_DIGEST;
process.env.PORT = "0";
process.env.DB_FILE = ":memory:";
export const { server } = await import("./local.js");
export const base = "http://localhost:" + server.address().port;
export async function post(path, data, token) {
  const res = await fetch(base + "/api/" + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer " + token,
    },
    body: JSON.stringify(data),
  });
  if (path === "chat")
    return (await res.text())
      .trim()
      .split("\n\n")
      .map((x) => JSON.parse(x.slice(6)));
  const body = await res.json();
  if (!res.ok) throw Error(body.error);
  return body;
}
export async function user(profile) {
  return (await post("eval/token", profile)).token;
}
