import { TestEnvironment } from 'jest-environment-jsdom';

// React Router uses the Fetch API when navigating. jsdom lacks these constructors.
export default class BrowserEnvironment extends TestEnvironment {
  async setup() {
    try {
      await super.setup();
      const { Request, Response, Headers } = globalThis;
      Object.assign(this.global, { Request, Response, Headers });
    } catch (error) {
      throw new Error('Browser test environment setup failed', {
        cause: error,
      });
    }
  }
}
