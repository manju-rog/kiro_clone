import { FastifyInstance } from 'fastify';
import { createReadStream } from 'fs';
import * as path from 'path';
import { createLogger } from '../utils/logger';

export class DocsRoutes {
  private logger = createLogger('docs-routes');

  async register(fastify: FastifyInstance): Promise<void> {
    // Serve the OpenAPI YAML directly
    fastify.get('/openapi.yaml', async (_req, reply) => {
      try {
        // Try multiple locations to be robust regardless of cwd
        const candidates = [
          // When running from repo root
          path.join(process.cwd(), 'docs', 'openapi', 'openapi.yaml'),
          // When running from services/orchestrator
          path.join(process.cwd(), '..', '..', 'docs', 'openapi', 'openapi.yaml'),
          // When running compiled from dist directory
          path.resolve(__dirname, '../../../docs/openapi/openapi.yaml')
        ];

        const fs = await import('fs');
        const specPath = candidates.find(p => {
          try { return fs.existsSync(p); } catch { return false; }
        });

        if (!specPath) {
          this.logger.error('OpenAPI spec not found in any candidate paths:', candidates);
          return reply.code(404).send('OpenAPI spec not found');
        }

        reply.type('application/yaml');
        return reply.send(createReadStream(specPath));
      } catch (err) {
        this.logger.error('Failed to serve openapi.yaml:', err);
        return reply.code(500).send('Failed to load OpenAPI spec');
      }
    });

    // Simple Swagger UI via CDN
    fastify.get('/docs', async (_req, reply) => {
      const html = `<!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8" />
        <title>Forge Orchestrator API Docs</title>
        <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
      </head>
      <body>
        <div id="swagger-ui"></div>
        <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
        <script>
          window.ui = SwaggerUIBundle({
            url: 'openapi.yaml',
            dom_id: '#swagger-ui',
            presets: [SwaggerUIBundle.presets.apis],
            layout: 'BaseLayout'
          });
        </script>
      </body>
      </html>`;
      reply.type('text/html').send(html);
    });

    this.logger.info('Docs routes registered at /docs and /openapi.yaml');
  }
}
