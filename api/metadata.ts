import { hostedFromEnvironment } from "../src/hosted.ts";

const hosted = hostedFromEnvironment();

export default { fetch: () => hosted.metadata() };
