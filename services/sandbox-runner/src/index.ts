// Sandbox runner service entry point
export class SandboxRunnerService {
  constructor() {
    console.log('Sandbox runner service initialized');
  }

  async start(): Promise<void> {
    console.log('Sandbox runner service started');
  }
}

if (require.main === module) {
  const service = new SandboxRunnerService();
  void service.start();
}
