# Mostrador · LYNXA Sistemas

Sistema de gestión comercial para negocios con mostrador: punto de venta, stock, caja por turnos, compras a proveedores y reportes. Se instala en la computadora del local y funciona sin depender de internet.

Desarrollado por Sofia Ludi. Es un producto comercial de LYNXA Sistemas, por eso el código del servidor no está publicado.

## Probalo

**[Abrir la demo](https://ludisofia1.github.io/mostrador-lynxa/demo/)**

Es la interfaz real del sistema, cargada con una perfumería de ejemplo. Como en GitHub Pages no corre el servidor Java, la carpeta `demo/` incluye un archivo (`demo-backend.js`) que atiende las mismas rutas de la API dentro del navegador, con las mismas reglas de negocio (promociones, IVA, turnos de caja, vales, permisos por rol). Se entra con un botón como administradora o como cajero. Los cambios se guardan solo en el navegador y se pueden borrar desde la pantalla de inicio de sesión.

## Capturas

**Venta:** búsqueda por código de barras o descripción, descuentos, promociones 2x1 y por cantidad, y cobro combinando efectivo, tarjeta, transferencia y vales.

![Venta](capturas/02-venta.png)

**Caja:** turno abierto con lo vendido, el efectivo esperado en el cajón, movimientos y cierre de turno con diferencia.

![Caja](capturas/03-caja.png)

**Panel:** artículos activos, bajo stock, inventario valorizado a costo y a venta, y lista de reposición.

![Panel](capturas/00-inicio.png)

**Reportes:** ventas por período, ticket promedio, medios de pago y detalle por día, exportables a Excel.

![Reportes](capturas/05-reportes.png)

## Qué hace

- Punto de venta con lector de código de barras, clientes, descuentos y comprobante para imprimir.
- Caja por turnos: apertura, ingresos y retiros, cierre con arqueo.
- Artículos con rubros, marcas, stock mínimo y actualización masiva de precios.
- Ingresos de mercadería desde proveedores, con reparto de gastos de envío y pagos.
- Ajustes, salidas y pérdidas de stock, con historial de movimientos.
- Devoluciones y cambios, con generación de vales a favor del cliente.
- Finanzas: saldo en efectivo y digital, gastos del negocio.
- Usuarios con roles (administración y caja) y permisos distintos para cada uno.

## Cómo está hecho

- Backend: Java 21, Spring Boot 3, Spring Data JPA y validación de datos.
- Base de datos: H2 en archivo, guardada en la compu del local.
- Seguridad: contraseñas con BCrypt y sesiones por usuario.
- Frontend: HTML, CSS y JavaScript.

> El comercio, los artículos, los clientes y los movimientos de la demo son datos de ejemplo.
