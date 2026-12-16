// Convierte los productos del carrito en el texto que se guarda en Google Sheets.
// Ejemplo: "2x hamburguesa (sin cebolla), 1x cola"
export function formatearPedido(pedidos) {
  return pedidos
    .map(({ item, cantidad, notas }) => {
      const detalle = notas && notas !== "normal" ? ` (${notas})` : "";
      return `${cantidad}x ${item}${detalle}`;
    })
    .join(", ");
}
