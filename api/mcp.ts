import { hostedFromEnvironment } from "../src/hosted.ts";

const hosted = hostedFromEnvironment();

export default { fetch: (request: Request) => hosted.mcp(request) };
