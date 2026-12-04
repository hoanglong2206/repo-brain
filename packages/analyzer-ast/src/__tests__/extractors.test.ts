import { describe, expect, it } from 'vitest';
import { GoLanguageExtractor } from '../extractors/go-extractor.js';
import { JavaSpringLanguageExtractor } from '../extractors/java-spring-extractor.js';
import { PythonLanguageExtractor } from '../extractors/python-extractor.js';
import { TypeScriptLanguageExtractor } from '../extractors/typescript-extractor.js';

describe('Language Extractors', () => {
  it('extracts import bindings, route callbacks, table hints, and pattern tags in TypeScript', async () => {
    const extractor = new TypeScriptLanguageExtractor();
    const res = await extractor.extract(
      'src/orders/order-controller.ts',
      `import axios from 'axios';
import { createOrder, type OrderInput } from './order-service.js';
import { z } from 'zod';

export function registerOrderRoutes(app: { post: (path: string, fn: unknown) => void }) {
  app.post('/orders', createOrder);
  const raw = 'SELECT * FROM orders';
  return axios.post('/orders', raw);
}
`,
    );

    expect(res.importBindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ specifier: 'axios', importedNames: ['axios'] }),
        expect.objectContaining({
          specifier: './order-service.js',
          importedNames: ['createOrder', 'OrderInput'],
        }),
        expect.objectContaining({ specifier: 'zod', importedNames: ['z'] }),
      ]),
    );
    expect(res.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'EXPOSES_ROUTE',
        targetId: 'route::POST /orders',
      }),
    );
    expect(res.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'CALLS',
        targetId: 'createOrder',
      }),
    );
    expect(res.tableHints).toContain('orders');
    expect(res.patternTags).toEqual(expect.arrayContaining(['http:axios', 'validation:zod']));
  });

  it('extracts Spring routes, DI calls, and entity table hints in Java', async () => {
    const extractor = new JavaSpringLanguageExtractor();
    const res = await extractor.extract(
      'src/main/java/com/example/OrderController.java',
      `package com.example;
import com.example.OrderService;
import org.springframework.web.bind.annotation.GetMapping;

public class OrderController {
  private final OrderService orderService;

  @GetMapping("/api/orders")
  public String listOrders() {
    return orderService.findAllOrders();
  }
}
`,
    );

    expect(res.roleTag).toBe('controller');
    expect(res.edges).toContainEqual(
      expect.objectContaining({ edgeType: 'EXPOSES_ROUTE', targetId: 'route::GET /api/orders' }),
    );
    expect(res.edges).toContainEqual(
      expect.objectContaining({ edgeType: 'CALLS', targetId: 'findAllOrders' }),
    );
    expect(res.importBindings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ specifier: 'com.example.OrderService', importedNames: ['OrderService'] }),
      ]),
    );
  });

  it('combines class-level @RequestMapping prefixes and extracts JpaRepository entity hints in Java', async () => {
    const extractor = new JavaSpringLanguageExtractor();

    const controllerRes = await extractor.extract(
      'src/main/java/com/example/WorkflowController.java',
      `package com.example;
@RestController
@RequestMapping("/v1/workflows")
public class WorkflowController {
  @PostMapping("/approve")
  public void approve() {}
}
`,
    );
    expect(controllerRes.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'EXPOSES_ROUTE',
        targetId: 'route::POST /v1/workflows/approve',
      }),
    );

    const repoRes = await extractor.extract(
      'src/main/java/com/example/OrderRepository.java',
      `package com.example;
public interface OrderRepository extends JpaRepository<OrderEntity, Long> {}
`,
    );
    expect(repoRes.roleTag).toBe('persistence');
    expect(repoRes.tableHints).toContain('OrderEntity');
  });

  it('extracts TS AST arrow functions, NestJS/object routes, re-exports, and symbol-scoped tableHints', async () => {
    const extractor = new TypeScriptLanguageExtractor();
    const res = await extractor.extract(
      'src/orders/order-api.ts',
      `import { OrderService } from './barrel.js';
export * from './dto.js';
export { helperFn } from './helpers.js';

@Controller('/v2/orders')
export class OrderController {
  @Get('/summary')
  async getSummary() {
    const q = 'SELECT * FROM order_summary';
    return q;
  }
}

export const registerFastifyRoutes = async (
  app: { route: (opts: unknown) => void },
) => {
  app.route({
    method: 'DELETE',
    url: '/v2/orders/:id',
    handler: deleteOrderHandler,
  });
};
`,
    );

    expect(res.reExports).toEqual(expect.arrayContaining(['./dto.js', './helpers.js']));
    expect(res.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'EXPOSES_ROUTE',
        targetId: 'route::GET /v2/orders/summary',
      }),
    );
    expect(res.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'EXPOSES_ROUTE',
        targetId: 'route::DELETE /v2/orders/:id',
      }),
    );
    expect(res.symbols.map((s) => s.name)).toContain('registerFastifyRoutes');
    expect(res.symbolTableHints?.['src/orders/order-api.ts::OrderController.getSummary']).toContain(
      'order_summary',
    );
  });

  it('extracts Java multi-line annotations, multi-path mappings, multi-line signatures, and internal calls', async () => {
    const extractor = new JavaSpringLanguageExtractor();
    const res = await extractor.extract(
      'src/main/java/com/example/BatchController.java',
      `package com.example;
@RestController
@RequestMapping(
  value = "/v1/batches"
)
public class BatchController {
  private final BatchService batchService;

  @RequestMapping(
    value = { "/run", "/trigger" },
    method = RequestMethod.POST
  )
  public ResponseEntity<String> triggerBatch(
    @RequestBody BatchRequest request
  ) {
    validateRequest(request);
    return batchService.executeBatch(request);
  }

  private void validateRequest(BatchRequest req) {}
}
`,
    );

    expect(res.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'EXPOSES_ROUTE',
        targetId: 'route::POST /v1/batches/run',
      }),
    );
    expect(res.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'EXPOSES_ROUTE',
        targetId: 'route::POST /v1/batches/trigger',
      }),
    );
    expect(res.edges).toContainEqual(
      expect.objectContaining({
        sourceId: 'src/main/java/com/example/BatchController.java::triggerBatch',
        targetId: 'validateRequest',
        edgeType: 'CALLS',
      }),
    );
    expect(res.edges).toContainEqual(
      expect.objectContaining({
        sourceId: 'src/main/java/com/example/BatchController.java::triggerBatch',
        targetId: 'executeBatch',
        edgeType: 'CALLS',
      }),
    );
  });

  it('extracts Python FastAPI/SQLAlchemy routes, security guards, and calls', async () => {
    const extractor = new PythonLanguageExtractor();
    const res = await extractor.extract(
      'app/orders/router.py',
      `from app.orders.service import create_order

@router.post("/api/orders")
async def post_order(payload: OrderCreate, user=Depends(get_current_user)):
    return create_order(payload)
`,
    );

    expect(res.language).toBe('python');
    expect(res.roleTag).toBe('controller');
    expect(res.edges).toContainEqual(
      expect.objectContaining({
        edgeType: 'EXPOSES_ROUTE',
        targetId: 'route::POST /api/orders',
      }),
    );
    const routeSym = res.symbols.find((s) => s.kind === 'route');
    expect(routeSym?.signature).toContain('Depends(get_current_user)');
    expect(res.edges).toContainEqual(
      expect.objectContaining({ edgeType: 'CALLS', targetId: 'create_order' }),
    );
  });

  it('extracts Go Gin handlers, middleware guards, struct types, and GORM table hints', async () => {
    const extractor = new GoLanguageExtractor();
    const res = await extractor.extract(
      'internal/orders/handler.go',
      `package orders

type OrderHandler struct{}

func (h *OrderHandler) Register(r *gin.Engine) {
  r.POST("/v1/orders", AuthMiddleware, CreateOrder)
}

func FindOrders(db *gorm.DB) {
  db.Table("orders").Find(&list)
}
`,
    );

    expect(res.language).toBe('go');
    expect(res.roleTag).toBe('controller');
    expect(res.edges).toContainEqual(
      expect.objectContaining({ edgeType: 'EXPOSES_ROUTE', targetId: 'route::POST /v1/orders' }),
    );
    const routeSym = res.symbols.find((s) => s.kind === 'route');
    expect(routeSym?.signature).toContain('AuthMiddleware');
    expect(res.tableHints).toContain('orders');
  });

  it('captures @PreAuthorize and @Transactional guards on Java routes', async () => {
    const extractor = new JavaSpringLanguageExtractor();
    const res = await extractor.extract(
      'src/main/java/com/example/SecureController.java',
      `package com.example;
@RestController
public class SecureController {
  @PreAuthorize("hasRole('ADMIN')")
  @Transactional
  @PostMapping("/v1/admin/reset")
  public void reset() {}
}
`,
    );
    const routeSym = res.symbols.find((s) => s.kind === 'route');
    expect(routeSym?.signature).toContain('@PreAuthorize');
    expect(routeSym?.signature).toContain('@Transactional');
  });

  it('extracts TS HTTP client apiCallHints (axios/fetch) and Nest @Cron entrypoints', async () => {
    const extractor = new TypeScriptLanguageExtractor();
    const res = await extractor.extract(
      'apps/web/src/services/order-api.ts',
      `import axios from 'axios';

export async function createOrder(payload: unknown) {
  return axios.post('/v1/orders', payload);
}

export async function loadOrder(id: string) {
  return fetch(\`/v1/orders/\${id}\`, { method: 'GET' });
}
`,
    );

    expect(res.apiCallHints).toEqual([
      {
        callerId: 'apps/web/src/services/order-api.ts::createOrder',
        method: 'POST',
        urlPath: '/v1/orders',
      },
      {
        callerId: 'apps/web/src/services/order-api.ts::loadOrder',
        method: 'GET',
        urlPath: '/v1/orders/:param',
      },
    ]);
  });

  it('captures Java @Scheduled, @KafkaListener entrypoints and @FeignClient outbound apiCallHints', async () => {
    const extractor = new JavaSpringLanguageExtractor();
    const jobRes = await extractor.extract(
      'src/main/java/com/example/OrderSyncJob.java',
      `package com.example;
@Component
public class OrderSyncJob {
  @Scheduled(cron = "0 * * * * *")
  public void reconcileOrders() {}

  @KafkaListener(topics = "orders.created")
  public void onOrderCreated(String payload) {}
}
`,
    );

    expect(jobRes.symbols.filter((s) => s.kind === 'route').map((s) => s.name)).toEqual([
      'CRON reconcileOrders',
      'EVENT orders.created',
    ]);

    const feignRes = await extractor.extract(
      'src/main/java/com/example/BillingFeignClient.java',
      `package com.example;
@FeignClient(name = "billing-service")
public interface BillingFeignClient {
  @PostMapping("/v1/billing/charge")
  void charge();
}
`,
    );

    expect(feignRes.symbols.some((s) => s.kind === 'route')).toBe(false);
    expect(feignRes.apiCallHints).toEqual([
      {
        callerId: 'src/main/java/com/example/BillingFeignClient.java::charge',
        method: 'POST',
        urlPath: '/v1/billing/charge',
      },
    ]);
  });

  it('ignores Map/Storage .get(key) lookups when extracting TS HTTP routes', async () => {
    const extractor = new TypeScriptLanguageExtractor();
    const res = await extractor.extract(
      'src/settings/aiModels.ts',
      `const cache = new Map<string, string>();
export function getSelectedSTT() {
  const k1 = cache.get('k1');
  const stt = settingsStorage.get('selectedstt');
  return { k1, stt };
}
`,
    );

    expect(res.symbols.some((s) => s.kind === 'route')).toBe(false);
    expect(res.edges.some((e) => e.edgeType === 'EXPOSES_ROUTE')).toBe(false);
  });
});
