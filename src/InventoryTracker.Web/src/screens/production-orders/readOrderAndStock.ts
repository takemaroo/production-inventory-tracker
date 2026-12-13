/**
 * The one read of a production order's line form that shows each material's stock: Send materials (design 16.8, the
 * Warehouse figure) and Complete order (design 16.9, the production storage figure). Shared so both read the order and
 * its stock the same way (decision #328 b).
 *
 * It lives here, beside the screens that use it, rather than in src/api/: it is not an API call of its own but two
 * calls put together for these forms (the order, then its materials' stock), and src/api/productionOrders.ts holds only
 * the production-order calls themselves (T-051).
 */
import type { ApiResult } from '../../api/http';
import { readProductionOrder, type OrderStatus, type ProductionOrder } from '../../api/productionOrders';
import type { StockRow } from '../../api/stock';
import { readStockFor } from '../../api/stockLookup';

/** What a line form with stock needs: the order with its lines, and the stock found for its materials. */
export interface OrderAndStock {
  readonly order: ProductionOrder;
  /**
   * The stock rows found, by material id. A material with no entry could not be read (its read failed, or the API did
   * not list it); its cell shows "-" and the form says the API checks the stock (decisions #214, #328 a).
   */
  readonly stock: ReadonlyMap<number, StockRow>;
}

/**
 * Reads order `number` (`GET /production-orders/{number}`), then, only when it has status `formStatus` (the one status
 * the form works in: Created to send, InProduction to complete), the stock of its materials through `readStockFor`
 * (decision #232: one `GET /stock/{itemId}` each up to 10 materials, otherwise `GET /stock?itemType=RawMaterial` pages
 * of 100, so 500 lines are at most 5 requests). An order in any other status gets no form, so its stock is not read.
 *
 * One read, so the screen has one loading line and one failure (design 12.11). Only the order read can fail it: the
 * stock read never fails, a material it could not read is simply missing from `stock` (decision #214).
 */
export async function readOrderAndStock(number: number, formStatus: OrderStatus): Promise<ApiResult<OrderAndStock>> {
  const orderRead = await readProductionOrder(number);
  if (!orderRead.ok) {
    return orderRead;
  }
  const order = orderRead.data;
  const materialIds = order.lines.map((line) => line.itemId);
  const stock = order.status === formStatus ? await readStockFor(materialIds, 'RawMaterial') : new Map<number, StockRow>();
  return { ok: true, status: orderRead.status, data: { order, stock } };
}
