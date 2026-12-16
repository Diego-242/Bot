import { test, mock, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

// Servicios simulados: la prueba no llama a Meta, Gemini ni Google Sheets.
const enviados = [];
const guardados = [];
let pedidosIA = [];
let sheetsDisponible = true;

mock.module('../services/whatsappServices.mjs', {
  namedExports: {
    enviarMensaje: async (telefono, texto) => enviados.push({ tipo: 'texto', telefono, texto }),
    enviarBotones: async (telefono, texto) => enviados.push({ tipo: 'botones', telefono, texto }),
    enviarDocumento: async (telefono, url) => enviados.push({ tipo: 'documento', telefono, url }),
  },
});
mock.module('../services/iaServices.mjs', {
  namedExports: { extraerPedidoConIA: async () => pedidosIA },
});
mock.module('../services/sheetsServices.mjs', {
  namedExports: {
    enviarPedidoASheets: async (telefono, detalle) => {
      if (!sheetsDisponible) return false;
      guardados.push({ telefono, detalle });
      return true;
    },
  },
});

// El webhook registra cada mensaje recibido; se silencia para leer bien el resultado.
mock.method(console, 'log', () => {});

let servidor;
let url;

before(async () => {
  const { default: webhookRoutes } = await import('../routes/webhookRoutes.mjs');
  const app = express();
  app.use(express.json());
  app.use('/webhook', webhookRoutes);
  servidor = app.listen(0);
  await new Promise((listo) => servidor.once('listening', listo));
  url = `http://localhost:${servidor.address().port}/webhook`;
});

after(() => servidor.close());

beforeEach(() => {
  enviados.length = 0;
  guardados.length = 0;
  pedidosIA = [];
  sheetsDisponible = true;
});

async function recibir(mensaje) {
  const respuesta = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ value: { messages: [mensaje] } }] }],
    }),
  });
  assert.equal(respuesta.status, 200);
  // El webhook responde 200 antes de procesar el mensaje.
  await new Promise((listo) => setTimeout(listo, 30));
}

const texto = (from, body) => recibir({ from, type: 'text', text: { body } });
const boton = (from, id) =>
  recibir({ from, type: 'interactive', interactive: { button_reply: { id } } });

test('registra en Sheets el pedido confirmado con cantidad y notas', async () => {
  await texto('593001', 'hola');
  pedidosIA = [
    { item: 'hamburguesa', cantidad: 2, notas: 'sin cebolla' },
    { item: 'cola', cantidad: 1, notas: 'normal' },
  ];
  await texto('593001', '2 hamburguesas sin cebolla y una cola');
  await boton('593001', 'btn_confirmar');

  assert.deepEqual(guardados, [
    { telefono: '593001', detalle: '2x hamburguesa (sin cebolla), 1x cola' },
  ]);
  assert.match(enviados.at(-1).texto, /enviado a la cocina/);
});

test('conserva el carrito si Sheets falla para poder reintentar', async () => {
  await texto('593002', 'hola');
  pedidosIA = [{ item: 'pizza', cantidad: 1, notas: 'normal' }];
  await texto('593002', 'una pizza');

  sheetsDisponible = false;
  await boton('593002', 'btn_confirmar');
  assert.match(enviados.at(-1).texto, /No pudimos registrar/);

  sheetsDisponible = true;
  await boton('593002', 'btn_confirmar');
  assert.equal(guardados.length, 1);
});

test('no registra nada si se confirma sin productos', async () => {
  await boton('593003', 'btn_confirmar');
  assert.equal(guardados.length, 0);
  assert.equal(enviados.length, 1);
});

test('responde a los botones de horario y menú', async () => {
  await boton('593004', 'btn_horario');
  assert.equal(enviados.at(-1).telefono, '593004');
  await boton('593004', 'btn_menu');
  assert.equal(enviados.length, 2);
});
