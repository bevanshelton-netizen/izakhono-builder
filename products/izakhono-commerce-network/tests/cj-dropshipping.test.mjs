import assert from "node:assert/strict";
import { CJDropshippingClient } from "../src/suppliers/cj-dropshipping.mjs";

const response = (payload, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
});
function makeStore() {
  const rows = new Map();
  return {
    rows,
    async get(key) { return rows.get(key) || null; },
    async claim(key, orderNumber) {
      if (rows.has(key)) return false;
      rows.set(key, { state: "processing", orderNumber });
      return true;
    },
    async complete(key, result) { rows.set(key, result); },
    async markUnknown(key, metadata) { rows.set(key, { state: "unknown", ...metadata }); },
  };
}
const shipping = {
  countryCode: "ZA", country: "South Africa", province: "Gauteng",
  city: "Johannesburg", name: "Test Customer", address: "1 Test Street",
  postalCode: "2000", phone: "+27110000000", email: "test@example.com",
};
const products = [{ vid: "CJ-VID-1", quantity: 1, storeLineItemId: "item-1" }];

async function testPaymentGate() {
  let calls = 0;
  const client = new CJDropshippingClient({ apiKey: "test", minIntervalMs: 0, fetcher: async () => { calls++; return response({code:200,data:{accessToken:"token"}}); } });
  await assert.rejects(() => client.createAndPayOrder({
    orderNumber:"ORDER-1",shipping,products,logisticName:"CJ Logistics",
    fromCountryCode:"CN",paymentVerified:false,idempotencyKey:"key-1",idempotencyStore:makeStore()
  }), /authoritatively verified/);
  assert.equal(calls, 0, "no supplier API call is made before customer payment verification");
}
async function testInsufficientBalance() {
  const paths = [];
  const client = new CJDropshippingClient({
    apiKey:"test",minIntervalMs:0,
    fetcher:async (url) => {
      paths.push(url);
      if (url.endsWith("/authentication/getAccessToken")) return response({code:200,data:{accessToken:"token",accessTokenExpiryDate:"2099-01-01T00:00:00Z"}});
      if (url.endsWith("/shopping/pay/getBalance")) return response({code:200,data:{amount:10}});
      throw new Error("unexpected call " + url);
    }
  });
  const result = await client.createAndPayOrder({
    orderNumber:"ORDER-2",shipping,products,logisticName:"CJ Logistics",
    fromCountryCode:"CN",paymentVerified:true,minimumBalanceUsd:20,
    idempotencyKey:"key-2",idempotencyStore:makeStore()
  });
  assert.equal(result.state,"supplier_balance_below_minimum");
  assert.equal(result.supplierOrderCreated,false);
  assert.equal(paths.filter((p)=>p.endsWith("/shopping/order/createOrderV3")).length,0);
}
async function testCompleteSupplierPaymentFlow() {
  const paths = [];
  const store = makeStore();
  const client = new CJDropshippingClient({
    apiKey:"test",minIntervalMs:0,
    fetcher:async (url,options={}) => {
      paths.push({url,options});
      if (url.endsWith("/authentication/getAccessToken")) return response({code:200,data:{accessToken:"token",refreshToken:"refresh",accessTokenExpiryDate:"2099-01-01T00:00:00Z"}});
      if (url.endsWith("/shopping/pay/getBalance")) return response({code:200,data:{amount:500}});
      if (url.endsWith("/shopping/order/createOrderV3")) return response({code:200,data:{orderId:"CJ-ORDER-1"}});
      if (url.endsWith("/shopping/order/addCart")) return response({code:200,data:{successCount:1}});
      if (url.endsWith("/shopping/order/addCartConfirm")) return response({code:200,data:{shipmentsId:"CJ-SHIP-1",submitSuccess:true}});
      if (url.endsWith("/shopping/order/saveGenerateParentOrder")) return response({code:200,data:{orderMoney:50,payId:"CJ-PAY-1"}});
      if (url.endsWith("/shopping/pay/payBalanceV2")) return response({code:200,success:true,data:null});
      throw new Error("unexpected call " + url);
    }
  });
  const result = await client.createAndPayOrder({
    orderNumber:"ORDER-3",shipping,products,logisticName:"CJ Logistics",
    fromCountryCode:"CN",paymentVerified:true,autoPayEnabled:true,
    minimumBalanceUsd:10,idempotencyKey:"key-3",idempotencyStore:store
  });
  assert.equal(result.state,"supplier_paid_waiting_dispatch");
  assert.equal(result.supplierOrderId,"CJ-ORDER-1");
  assert.equal(result.shipmentOrderId,"CJ-SHIP-1");
  assert.equal(result.paid,true);
  assert.equal(paths.filter((p)=>p.url.endsWith("/shopping/pay/payBalanceV2")).length,1);
  assert.equal(store.rows.get("key-3").state,"supplier_paid_waiting_dispatch");
  const createCall=paths.find((p)=>p.url.endsWith("/shopping/order/createOrderV3"));
  const body=JSON.parse(createCall.options.body);
  assert.equal(body.payType,3);
  assert.equal(body.shopLogisticsType,2);
  assert.equal(body.isSandbox,0);
}
async function testProductAndStockSync() {
  const urls = [];
  const client = new CJDropshippingClient({
    apiKey:"test",minIntervalMs:0,
    fetcher:async (url) => {
      urls.push(url);
      if (url.endsWith("/authentication/getAccessToken")) return response({code:200,data:{accessToken:"token",accessTokenExpiryDate:"2099-01-01T00:00:00Z"}});
      if (url.includes("/product/listV2?")) return response({code:200,data:{content:[{productList:[{id:"P-1",sku:"SKU-1"}]}]}});
      if (url.includes("/product/globalWarehouseList")) return response({code:200,data:[{countryCode:"US",disabled:false}]});
      if (url.includes("/product/variant/queryByVid?")) return response({code:200,data:{vid:"V-1",inventories:[]}});
      if (url.includes("/product/stock/queryByVid?")) return response({code:200,data:[{vid:"V-1",totalInventoryNum:10}]});
      throw new Error("unexpected call " + url);
    }
  });
  const products=await client.searchProducts({keyword:"home",countryCode:"US",minimumInventory:5});
  const warehouses=await client.getGlobalWarehouses();
  const variant=await client.getVariant("V-1");
  const stock=await client.getVariantStock("V-1");
  assert.equal(products.content[0].productList[0].sku,"SKU-1");
  assert.equal(warehouses[0].countryCode,"US");
  assert.equal(variant.vid,"V-1");
  assert.equal(stock[0].totalInventoryNum,10);
  assert.ok(urls.some((url)=>url.includes("countryCode=US")));
}
await testPaymentGate();
await testInsufficientBalance();
await testProductAndStockSync();
await testCompleteSupplierPaymentFlow();
console.log("CJ adapter tests passed: payment gate, supplier balance gate, idempotent order flow and supplier wallet payment");
