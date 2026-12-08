// @actions/github sends requests with undici's fetch, which nock cannot intercept.
// Without a proxy it uses undici's global dispatcher, so a MockAgent set there answers instead.
const { MockAgent, setGlobalDispatcher } = require("undici");

const JSON_HEADERS = { headers: { "content-type": "application/json" } };

module.exports = function mockGithubApi() {
  const agent = new MockAgent();
  agent.disableNetConnect();
  setGlobalDispatcher(agent);
  const github = agent.get("https://api.github.com");

  return {
    agent,
    get: (path, status, body) => github.intercept({ path, method: "GET" }).reply(status, body, JSON_HEADERS),
    post: (path, status, body = {}) => github.intercept({ path, method: "POST" }).reply(status, body, JSON_HEADERS),
  };
};
