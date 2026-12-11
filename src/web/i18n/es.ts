/**
 * Spanish translations keyed by the English source text. Missing keys fall back
 * to English, so a new label never breaks the interface.
 */
export const es: Record<string, string> = {
  // --- Navigation, shell and authentication ---
  'Private portfolio control center': 'Centro de control de carteras privado',
  'Portfolio Control Center': 'Centro de control de carteras',
  'Ledger, FIFO and multi-currency cash': 'Libro mayor, FIFO y efectivo multidivisa',
  Portfolio: 'Cartera',
  Portfolios: 'Carteras',
  'Your portfolios': 'Tus carteras',
  'Select…': 'Selecciona…',
  'Select an asset': 'Selecciona un activo',
  'Select an asset…': 'Selecciona un activo…',
  'Sign in': 'Iniciar sesión',
  'Sign out': 'Cerrar sesión',
  'Sign out everywhere': 'Cerrar sesión en todos los dispositivos',
  'Authenticator code': 'Código del autenticador',
  'Backup code': 'Código de respaldo',
  'Backup codes': 'Códigos de respaldo',
  'Enter the current 6-digit code from your authenticator app.':
    'Introduce el código de 6 dígitos actual de tu aplicación de autenticación.',
  'Each backup code can be used once.': 'Cada código de respaldo se puede usar una sola vez.',
  'Use a backup code instead': 'Usar un código de respaldo',
  'Use an authenticator code instead': 'Usar un código del autenticador',
  'Verifying…': 'Verificando…',
  'This application has a single owner. There is no public signup.':
    'Esta aplicación tiene un único propietario. No hay registro público.',
  'Protected by TOTP and an HMAC-signed session cookie. No third-party identity service.':
    'Protegido por TOTP y una cookie de sesión firmada con HMAC. Sin servicio de identidad de terceros.',
  'Checking your session…': 'Comprobando tu sesión…',
  'Connection problem': 'Problema de conexión',
  'The application could not start': 'La aplicación no pudo iniciarse',
  'Try again': 'Reintentar',
  Recovery: 'Recuperación',
  Language: 'Idioma',
  'Generate backup codes': 'Generar códigos de respaldo',
  'Generating…': 'Generando…',
  Generated: 'Generado',
  'Save these codes now. They will not be shown again.':
    'Guarda estos códigos ahora. No se volverán a mostrar.',
  'Codes are stored only as SHA-256 hashes and can be issued once. If you lose your authenticator, a backup code is the only way back in without rotating the TOTP secret. Save them offline before closing this page.':
    'Los códigos solo se almacenan como hashes SHA-256 y pueden emitirse una vez. Si pierdes el autenticador, un código de respaldo es la única forma de volver a entrar sin rotar el secreto TOTP. Guárdalos sin conexión antes de cerrar esta página.',
  '. Each code works once.': '. Cada código funciona una sola vez.',

  // --- Common actions and fields ---
  Add: 'Añadir',
  'Add account': 'Añadir cuenta',
  'Add asset': 'Añadir activo',
  'Apply filters': 'Aplicar filtros',
  'Apply as valuation': 'Aplicar como valoración',
  Archive: 'Archivar',
  'Archive portfolio': 'Archivar cartera',
  Cancel: 'Cancelar',
  Close: 'Cerrar',
  Correct: 'Corregir',
  Create: 'Crear',
  'Create portfolio': 'Crear cartera',
  'Delete list': 'Eliminar lista',
  Edit: 'Editar',
  Exclude: 'Excluir',
  'Fetch history': 'Obtener historial',
  'Import rows': 'Importar filas',
  'New portfolio': 'Nueva cartera',
  'New watchlist': 'Nueva lista de seguimiento',
  Next: 'Siguiente',
  Previous: 'Anterior',
  'Record a transaction': 'Registrar una operación',
  'Record correction': 'Registrar corrección',
  'Refresh dividends': 'Actualizar dividendos',
  'Refresh FX': 'Actualizar tipos de cambio',
  'Refresh preview': 'Actualizar vista previa',
  'Refresh quotes': 'Actualizar cotizaciones',
  Remove: 'Quitar',
  'Rename watchlist': 'Renombrar lista de seguimiento',
  Reset: 'Restablecer',
  'Reset filters': 'Restablecer filtros',
  Restore: 'Restaurar',
  'Restore portfolio': 'Restaurar cartera',
  'Save account': 'Guardar cuenta',
  'Save asset': 'Guardar activo',
  'Save FX rate': 'Guardar tipo de cambio',
  'Save name': 'Guardar nombre',
  'Save valuation': 'Guardar valoración',
  Search: 'Buscar',
  'Select a saved rate.': 'Selecciona un tipo guardado.',
  'Select or create a watchlist to manage its assets.':
    'Selecciona o crea una lista de seguimiento para gestionar sus activos.',
  'Use a saved FX rate': 'Usar un tipo de cambio guardado',
  'Use the mapped account column': 'Usar la columna de cuenta asignada',
  Account: 'Cuenta',
  'Account name': 'Nombre de la cuenta',
  'Account breakdown': 'Desglose por cuenta',
  Amount: 'Importe',
  Asset: 'Activo',
  'Asset name': 'Nombre del activo',
  'Asset type': 'Tipo de activo',
  Balance: 'Saldo',
  Base: 'Base',
  'Base currency': 'Divisa base',
  'Base currency:': 'Divisa base:',
  Cash: 'Efectivo',
  'Cash balance': 'Saldo de efectivo',
  'Cash effect': 'Efecto en efectivo',
  'Cash effect delta': 'Delta del efecto en efectivo',
  Category: 'Categoría',
  Change: 'Variación',
  'Change %': 'Variación %',
  'Change % max': 'Variación % máx.',
  'Change % min': 'Variación % mín.',
  Commission: 'Comisión',
  Country: 'País',
  Currency: 'Divisa',
  Date: 'Fecha',
  'Default account': 'Cuenta predeterminada',
  Delimiter: 'Delimitador',
  Details: 'Detalles',
  From: 'Desde',
  'FX conversion rate': 'Tipo de conversión de divisas',
  'FX rate to': 'Tipo de cambio a',
  'FX rates': 'Tipos de cambio',
  'Institution (optional)': 'Institución (opcional)',
  Kind: 'Tipo',
  'Name, ticker, ISIN…': 'Nombre, ticker, ISIN…',
  Note: 'Nota',
  'Optional reference or explanation': 'Referencia o explicación opcional',
  'Payment date': 'Fecha de pago',
  'Payment date (cash basis)': 'Fecha de pago (base de efectivo)',
  Price: 'Precio',
  Provider: 'Proveedor',
  Quality: 'Calidad',
  Quantity: 'Cantidad',
  'Quantity delta': 'Delta de cantidad',
  'Quote currency': 'Divisa de cotización',
  Rate: 'Tipo',
  Scope: 'Ámbito',
  'Settlement date (optional)': 'Fecha de liquidación (opcional)',
  'Source amount': 'Importe de origen',
  Status: 'Estado',
  Supports: 'Soporta',
  'Target currency': 'Divisa de destino',
  Ticker: 'Ticker',
  To: 'Hasta',
  'Trade date': 'Fecha de operación',
  Type: 'Tipo',
  'Unit cost': 'Coste unitario',
  'Unit price': 'Precio unitario',
  Valuation: 'Valoración',
  Value: 'Valor',
  'Value (': 'Valor (',
  'Total (': 'Total (',
  'Net (': 'Neto (',
  'Base cost basis': 'Coste base',
  'Avg cost': 'Coste medio',
  'Avg unit cost': 'Coste unitario medio',
  'Average acquisition cost': 'Coste medio de adquisición',
  Remaining: 'Restante',
  'Remaining cost': 'Coste restante',
  'Remaining FIFO cost': 'Coste FIFO restante',
  Acquired: 'Adquirido',
  Gross: 'Bruto',
  'Gross amount': 'Importe bruto',
  'Gross dividend': 'Dividendo bruto',
  'Gross dividends': 'Dividendos brutos',
  Net: 'Neto',
  'Net dividends received': 'Dividendos netos recibidos',
  'Other taxes': 'Otros impuestos',
  Taxes: 'Impuestos',
  Withholding: 'Retención',
  'Withholding tax': 'Retención fiscal',
  'Withholding, taxes & fees': 'Retención, impuestos y comisiones',
  'Fees / tax': 'Comisiones / impuestos',
  fee: 'comisión',
  tax: 'impuesto',
  wh: 'retención',
  net: 'neto',
  'manual ·': 'manual ·',
  unit: 'unitaria',
  total: 'total',
  units: 'unidades',

  // --- Portfolio and accounts ---
  'Append-only ledger': 'Libro mayor de solo adición',
  'Append-only ledger · CSV import · optional market data · manual valuations':
    'Libro mayor de solo adición · Importación CSV · Datos de mercado opcionales · Valoraciones manuales',
  'Append transaction': 'Registrar operación',
  'Immutable history': 'Historial inmutable',
  'Derived balances': 'Saldos derivados',
  'Derived from the ledger': 'Derivado del libro mayor',
  'Derived projection': 'Proyección derivada',
  'Core holdings': 'Posiciones principales',
  Custody: 'Custodia',
  'Financial accounts': 'Cuentas financieras',
  'Cash & bank': 'Efectivo y bancos',
  'Cash basis': 'Base de efectivo',
  'Cash by account and currency': 'Efectivo por cuenta y divisa',
  'Position scope': 'Ámbito de posiciones',
  Positions: 'Posiciones',
  Open: 'Abierta',
  'Open lots': 'Lotes abiertos',
  'FIFO detail': 'Detalle FIFO',
  'Listed investment': 'Inversión cotizada',
  'Manually valued': 'Valorado manualmente',
  'Manual input': 'Entrada manual',
  'Manual valuations': 'Valoraciones manuales',
  'Current valuation': 'Valoración actual',
  'Valuation evolution': 'Evolución de la valoración',
  'Portfolio archived': 'Cartera archivada',
  archived: 'archivado',
  Archived: 'Archivado',
  '(archived)': '(archivado)',
  '· archived': '· archivado',
  'Portfolio overview': 'Resumen de la cartera',
  'Portfolio charts': 'Gráficos de la cartera',
  'Portfolio value evolution': 'Evolución del valor de la cartera',
  'Total net worth': 'Patrimonio neto total',
  'Global net worth': 'Patrimonio neto global',
  'Total portfolio value': 'Valor total de la cartera',
  'Total value': 'Valor total',
  'Asset allocation': 'Distribución de activos',
  'Asset detail': 'Detalle del activo',
  'Asset screener': 'Buscador de activos',
  Assets: 'Activos',
  assets: 'activos',
  'By account': 'Por cuenta',
  'By account / institution': 'Por cuenta / institución',
  'By asset': 'Por activo',
  'By asset class': 'Por clase de activo',
  'By asset type': 'Por tipo de activo',
  'By currency': 'Por divisa',
  'By year': 'Por año',
  'Distribution by account': 'Distribución por cuenta',
  'Distribution by asset class': 'Distribución por clase de activo',
  'Distribution by currency': 'Distribución por divisa',
  'Exposure breakdown': 'Desglose de exposición',
  'External / consolidated': 'Externo / consolidado',
  Consolidated: 'Consolidado',
  Catalog: 'Catálogo',
  'Observed FX rates': 'Tipos de cambio observados',
  Observed: 'Observado',
  'Daily market movement': 'Movimiento diario del mercado',
  'Recent market movements': 'Movimientos recientes del mercado',
  'Market data': 'Datos de mercado',
  Market: 'Mercado',
  market: 'mercado',
  Latest: 'Último',
  'Latest price': 'Último precio',
  'Latest quote': 'Última cotización',
  'Price history': 'Historial de precios',
  'Price variation': 'Variación de precio',
  '52-week range': 'Rango de 52 semanas',
  '52w position': 'Posición 52 semanas',
  '52w position max': 'Posición 52 semanas máx.',
  '52w position min': 'Posición 52 semanas mín.',
  'P/E max': 'P/E máx.',
  'P/E min': 'P/E mín.',
  'P/E ratio': 'Ratio P/E',
  High: 'Máximo',
  Low: 'Mínimo',
  'Announced dividends': 'Dividendos anunciados',
  'Dividend income': 'Ingresos por dividendos',
  'Dividend income (net)': 'Ingresos por dividendos (netos)',
  dividend: 'dividendo',
  payment: 'pago',
  Transactions: 'Operaciones',
  'Asset / source': 'Activo / fuente',
  'Your position': 'Tu posición',
  'Values in the portfolio base currency': 'Valores en la divisa base de la cartera',
  'Valued manually (no market price expected)':
    'Valorado manualmente (no se espera precio de mercado)',
  'Add or restore an account first': 'Añade o restaura primero una cuenta',
  'Asset detail could not be loaded.': 'No se pudo cargar el detalle del activo.',
  'Data could not be loaded': 'No se pudieron cargar los datos',
  'Ledger loaded': 'Libro mayor cargado',
  Licence: 'Licencia',
  Data: 'Datos',
  'valuation.': 'valoración.',
  'Phase 5 · Application features': 'Fase 5 · Funciones de la aplicación',
  'Phase 5 · Application view': 'Fase 5 · Vista de la aplicación',
  'Pay date': 'Fecha de pago',
  'Ex date': 'Fecha ex',
  Ex: 'Ex',
  'Optional feed': 'Fuente opcional',
  'Cached data only': 'Solo datos en caché',
  'Cached history': 'Historial en caché',
  'Fetching…': 'Obteniendo…',
  'Filtering…': 'Filtrando…',
  Loading: 'Cargando',
  'Loading…': 'Cargando…',
  'loading…': 'cargando…',
  'Loading asset detail…': 'Cargando detalle del activo…',
  'Loading assets…': 'Cargando activos…',
  'Loading watchlists…': 'Cargando listas de seguimiento…',
  'Refreshing…': 'Actualizando…',
  'Spreadsheet transfer': 'Transferencia de hoja de cálculo',
  'Import transactions from CSV': 'Importar operaciones desde CSV',
  'CSV file': 'Archivo CSV',
  'Selected file:': 'Archivo seleccionado:',
  'Detect automatically': 'Detectar automáticamente',
  'Comma (,)': 'Coma (,)',
  'Semicolon (;)': 'Punto y coma (;)',
  Tab: 'Tabulador',
  'Pipe (|)': 'Barra vertical (|)',
  'First row contains column names': 'La primera fila contiene los nombres de columna',
  'Not mapped': 'Sin asignar',
  'Import summary.': 'Resumen de importación.',
  Imported: 'Importadas',
  ', skipped': ', omitidas',
  'duplicate(s), rejected': 'duplicadas, rechazadas',
  'and excluded': 'y excluidas',
  'row(s).': 'filas.',
  'data row(s):': 'filas de datos:',
  'ready,': 'listas,',
  'invalid,': 'no válidas,',
  'duplicate(s). Invalid rows are never stored; fix the mapping or exclude them.':
    'duplicadas. Las filas no válidas nunca se guardan; corrige el mapeo o exclúyelas.',
  'Rejected rows were not stored.': 'Las filas rechazadas no se guardaron.',
  'Every accepted row was stored.': 'Todas las filas aceptadas se guardaron.',
  'Import finished. The preview now reflects the stored transactions.':
    'Importación completada. La vista previa refleja ahora las operaciones guardadas.',
  'The CSV file is too large for a single import.':
    'El archivo CSV es demasiado grande para una sola importación.',
  'Select a CSV file first.': 'Selecciona primero un archivo CSV.',
  Watchlists: 'Listas de seguimiento',
  Watchlist: 'Lista de seguimiento',
  'This watchlist is empty.': 'Esta lista de seguimiento está vacía.',
  'Follow without trading': 'Seguir sin operar',
  list: 'lista',
  s: 's',
  match: 'coincidencia',
  matches: 'coincidencias',
  None: 'Ninguno',
  'Not configured': 'No configurado',
  Configured: 'Configurado',
  'Not provided by the configured provider.': 'No lo proporciona el proveedor configurado.',
  'Nothing recorded yet.': 'Aún no hay nada registrado.',
  'No rows': 'Sin filas',
  'No ticker': 'Sin ticker',
  'No valuation': 'Sin valoración',
  'No positions.': 'Sin posiciones.',
  'No corrections recorded': 'Sin correcciones registradas',
  'No watchlists yet. Create one to start following assets.':
    'Aún no hay listas de seguimiento. Crea una para empezar a seguir activos.',
  'No portfolios yet.': 'Aún no hay carteras.',
  'No accounts yet.': 'Aún no hay cuentas.',
  'No assets yet.': 'Aún no hay activos.',
  'No valuations recorded.': 'Sin valoraciones registradas.',
  'No dividends recorded.': 'Sin dividendos registrados.',
  'No FX rates recorded.': 'Sin tipos de cambio registrados.',
  'No cash movements yet.': 'Aún no hay movimientos de efectivo.',
  'No open lots.': 'Sin lotes abiertos.',
  'No transactions recorded yet.': 'Aún no hay operaciones registradas.',
  'No valuation dates yet.': 'Aún no hay fechas de valoración.',
  'No dividends recorded. Append a DIVIDEND transaction to start tracking dividend income.':
    'Sin dividendos registrados. Añade una operación DIVIDEND para empezar a seguir los ingresos por dividendos.',
  'No open positions. Add an account, an asset and a buy transaction.':
    'Sin posiciones abiertas. Añade una cuenta, un activo y una operación de compra.',
  'No positions, cash balances or manually valued assets recorded yet.':
    'Aún no hay posiciones, saldos de efectivo ni activos valorados manualmente.',
  'No active assets. Add an asset with a ticker to enable market data.':
    'No hay activos activos. Añade un activo con ticker para habilitar los datos de mercado.',
  'No announced dividends cached. Provider dividend coverage is limited; received dividends remain ledger transactions.':
    'No hay dividendos anunciados en caché. La cobertura de dividendos del proveedor es limitada; los dividendos recibidos siguen siendo operaciones del libro mayor.',
  'No asset matched these filters. Loosen or clear a filter to see more results.':
    'Ningún activo coincidió con estos filtros. Relaja o borra un filtro para ver más resultados.',
  'No cached bars for the last year. Fetch history to load them.':
    'No hay series en caché del último año. Obtén el historial para cargarlas.',
  'No cached quote. Refresh market data to load one.':
    'No hay cotización en caché. Actualiza los datos de mercado para cargar una.',
  'No cached quotes yet. Refresh market data to see recent movements. The dashboard remains usable without a provider.':
    'Aún no hay cotizaciones en caché. Actualiza los datos de mercado para ver movimientos recientes. El panel sigue siendo usable sin proveedor.',
  'No cached price history yet. Use “Fetch history” to load it explicitly.':
    'Aún no hay historial de precios en caché. Usa «Obtener historial» para cargarlo explícitamente.',
  'Record at least two valuations to see an evolution line.':
    'Registra al menos dos valoraciones para ver una línea de evolución.',
  'No priced assets yet.': 'Aún no hay activos con precio.',
  'No priced components yet.': 'Aún no hay componentes con precio.',
  'No data to chart yet.': 'Aún no hay datos para representar.',
  'Nothing to show yet.': 'Aún no hay nada que mostrar.',

  // --- Explanations, captions and hints ---
  'Append-only transactions, account-scoped FIFO, derived cash and multi-currency net worth. Market data is optional and only shown when cached; no price or performance is invented.':
    'Operaciones de solo adición, FIFO por cuenta, efectivo derivado y patrimonio neto multidivisa. Los datos de mercado son opcionales y solo se muestran cuando están en caché; no se inventa ningún precio ni rendimiento.',
  'Assets without a cached quote are listed without a price rather than assumed unchanged.':
    'Los activos sin cotización en caché se listan sin precio en lugar de suponer que no han cambiado.',
  'A buy correction accepts only a negative quantity delta: it reduces the corrected acquisition without recognizing a realized result.':
    'Una corrección de compra solo acepta un delta de cantidad negativo: reduce la adquisición corregida sin reconocer un resultado realizado.',
  'A quantity correction derives the cash effect automatically from the corrected amount; enter one only for a cash-only correction.':
    'Una corrección de cantidad deriva el efecto en efectivo automáticamente del importe corregido; introduce uno solo para una corrección exclusivamente de efectivo.',
  'A sale reversal accepts only a positive quantity delta: it restores the original FIFO lots and is rejected when later disposals already changed FIFO history.':
    'Una reversión de venta solo acepta un delta de cantidad positivo: restaura los lotes FIFO originales y se rechaza cuando ventas posteriores ya cambiaron el historial FIFO.',
  'A valuation is a user assertion, not an observed market price. Unrealized results stay empty until one exists for the asset.':
    'Una valoración es una afirmación del usuario, no un precio de mercado observado. Los resultados no realizados quedan vacíos hasta que exista una para el activo.',
  'Buys and sells use the asset quote currency. A non-base currency requires a manual FX rate; the rate is preserved with the transaction. History is never edited in place.':
    'Las compras y ventas usan la divisa de cotización del activo. Una divisa distinta de la base requiere un tipo de cambio manual; el tipo se conserva con la operación. El historial nunca se edita in situ.',
  "Cached bars are returned first; fetching is an explicit action and uses the history provider's quota.":
    'Las series en caché se devuelven primero; la descarga es una acción explícita y consume la cuota del proveedor de historial.',
  'Cached daily closes for the last year. Only stored points are charted; missing days are not interpolated.':
    'Cierres diarios en caché del último año. Solo se representan los puntos almacenados; los días ausentes no se interpolan.',
  'Cash is derived per account and currency. Accounts can represent brokers, banks, pension providers or cash wallets.':
    'El efectivo se deriva por cuenta y divisa. Las cuentas pueden representar brókers, bancos, planes de pensiones o monederos de efectivo.',
  'Charts reuse the same ledger, valuation and net-worth calculations as the tables. Missing values stay missing; no historical point is manufactured.':
    'Los gráficos reutilizan los mismos cálculos de libro mayor, valoración y patrimonio neto que las tablas. Los valores ausentes siguen ausentes; no se fabrica ningún punto histórico.',
  'Computed at valuation dates from the append-only ledger. Unpriced positions are counted but never assigned an invented market value.':
    'Calculado en las fechas de valoración a partir del libro mayor de solo adición. Las posiciones sin precio se cuentan pero nunca se les asigna un valor de mercado inventado.',
  'Corrections are append-only ADJUSTMENT deltas referencing':
    'Las correcciones son deltas ADJUSTMENT de solo adición que referencian',
  'Counts of held positions by asset class, currency and account. No monetary total is mixed across currencies.':
    'Recuento de posiciones mantenidas por clase de activo, divisa y cuenta. Ningún total monetario se mezcla entre divisas.',
  'Dividends are recognised when received. Gross and withholding come from the recorded components; net follows the actual cash effect, including append-only corrections. There are no forecasts, accruals or invented exchange rates.':
    'Los dividendos se reconocen cuando se reciben. El bruto y la retención proceden de los componentes registrados; el neto sigue el efecto real en efectivo, incluidas las correcciones de solo adición. No hay previsiones, devengos ni tipos de cambio inventados.',
  'Enter the signed cash movement for this correction.':
    'Introduce el movimiento de efectivo con signo para esta corrección.',
  'Filters use the asset catalogue plus cached quotes and fundamentals. No provider is called here, and a missing value never counts as zero.':
    'Los filtros usan el catálogo de activos más las cotizaciones y datos fundamentales en caché. Aquí no se llama a ningún proveedor y un valor ausente nunca cuenta como cero.',
  'ISIN is unique when supplied. The catalog is global and extensible to pensions, deposits, physical gold and other wealth assets. Edit an asset here; record its value below as a total or unit valuation without creating a transaction.':
    'El ISIN es único cuando se proporciona. El catálogo es global y ampliable a pensiones, depósitos, oro físico y otros activos patrimoniales. Edita un activo aquí; registra su valor abajo como valoración total o unitaria sin crear una operación.',
  'It can still be changed while the ledger is empty.':
    'Todavía se puede cambiar mientras el libro mayor esté vacío.',
  'It is locked because transactions or valuations already exist; historical rows keep the base currency they were recorded with.':
    'Está bloqueada porque ya existen operaciones o valoraciones; las filas históricas conservan la divisa base con la que se registraron.',
  'Listed positions, ledger cash and manually valued assets in one view. A position or balance is counted once; assets without a valuation are listed but never valued at zero. Conversions use the FX rate stored with each record.':
    'Posiciones cotizadas, efectivo del libro mayor y activos valorados manualmente en una sola vista. Una posición o saldo se cuenta una vez; los activos sin valoración se listan pero nunca se valoran a cero. Las conversiones usan el tipo de cambio guardado con cada registro.',
  "Manual FX rates take precedence when a quote is applied. Market rates never rewrite a transaction's historical FX.":
    'Los tipos de cambio manuales tienen prioridad cuando se aplica una cotización. Los tipos de mercado nunca reescriben el tipo histórico de una operación.',
  'Map at least the transaction type and trade date columns to validate the rows.':
    'Asigna al menos las columnas de tipo de operación y fecha de operación para validar las filas.',
  'Market data is informational. Refreshing only updates the local cache; it never changes the ledger or replaces a manual valuation automatically. Applying a quote is a deliberate action that creates a':
    'Los datos de mercado son informativos. Actualizar solo cambia la caché local; nunca modifica el libro mayor ni sustituye automáticamente una valoración manual. Aplicar una cotización es una acción deliberada que crea una',
  'Reusable manual rates for future entries. Saving a new rate never rewrites the FX rate already stored on a transaction or valuation.':
    'Tipos manuales reutilizables para futuras entradas. Guardar un nuevo tipo nunca reescribe el tipo de cambio ya almacenado en una operación o valoración.',
  'Share of priced net worth by wealth category.':
    'Porcentaje del patrimonio neto con precio por categoría patrimonial.',
  'These are market announcements, not received cash. Received dividends continue to come from DIVIDEND transactions in the ledger.':
    'Son anuncios de mercado, no efectivo recibido. Los dividendos recibidos siguen procediendo de operaciones DIVIDEND del libro mayor.',
  'This transaction type supports cash-only corrections; quantity deltas are not allowed.':
    'Este tipo de operación solo admite correcciones de efectivo; no se permiten deltas de cantidad.',
  'Total at each recorded valuation date. Unpriced positions are excluded from the value.':
    'Total en cada fecha de valoración registrada. Las posiciones sin precio se excluyen del valor.',
  'Upload a UTF-8 CSV file, map its columns to the ledger fields and review every row before importing. Rows are imported through the normal transaction validation; existing FIFO and append-only rules are preserved. A stable external reference prevents importing the same row twice.':
    'Sube un archivo CSV UTF-8, asigna sus columnas a los campos del libro mayor y revisa cada fila antes de importar. Las filas se importan mediante la validación normal de operaciones; se conservan las reglas FIFO y de solo adición existentes. Una referencia externa estable evita importar la misma fila dos veces.',
  'Watchlists only reference assets. They do not create alerts, notifications or trades, and prices are shown only when already cached.':
    'Las listas de seguimiento solo referencian activos. No crean alertas, notificaciones ni operaciones, y los precios solo se muestran cuando ya están en caché.',
  'You do not currently hold this asset in this portfolio. There is no position, cost basis or valuation to show.':
    'Actualmente no tienes este activo en esta cartera. No hay posición, coste ni valoración que mostrar.',
  'Base-converted value grouped by the currency the component was recorded in.':
    'Valor convertido a la divisa base, agrupado por la divisa en la que se registró el componente.',
  'Priced value grouped by detailed asset type.':
    'Valor con precio agrupado por tipo de activo detallado.',
  'Priced value grouped by financial account or external source.':
    'Valor con precio agrupado por cuenta financiera o fuente externa.',
  '(only when the asset is not in': '(solo cuando el activo no está en',
  '; the ledger stays the source of truth.': '; el libro mayor sigue siendo la fuente de verdad.',
  '. They are technical corrections, not new trades.':
    '. Son correcciones técnicas, no nuevas operaciones.',
  '· as of': '· a fecha de',
  '· corrected by': '· corregido por',
  '· manual valuation': '· valoración manual',
  '· more available': '· hay más disponibles',
  '· outdated': '· desactualizado',
  '· Pay': '· Pago',
  '· settles': '· liquida',
  '· taxes': '· impuestos',
  'of covered holdings ·': 'de las posiciones cubiertas ·',
  'unrealised ·': 'no materializado ·',
  'valued ·': 'valorados ·',
  priced: 'con precio',
  unpriced: 'sin precio',
  Unpriced: 'Sin precio',
  Unrealised: 'No materializado',
  Unrealized: 'No realizado',
  Realized: 'Materializado',
  realised: 'materializado',
  corrected: 'corregido',
  corrects: 'corrige',
  'Priced / unpriced': 'Con precio / sin precio',
  'Overall result': 'Resultado global',
  'As of': 'A fecha de',
  'Quality · as of': 'Calidad · a fecha de',
  'vs previous close': 'frente al cierre anterior',
  'Unknown account': 'Cuenta desconocida',
  'Watchlist item': 'Elemento de la lista de seguimiento',

  // --- Asset types and market quality labels ---
  Stock: 'Acción',
  'Mutual fund': 'Fondo de inversión',
  Bond: 'Bono',
  Pension: 'Plan de pensiones',
  Deposit: 'Depósito',
  'Physical gold': 'Oro físico',
  'Real estate': 'Inmobiliario',
  Other: 'Otro',
  'All types': 'Todos los tipos',
  'All accounts': 'Todas las cuentas',
  'All assets': 'Todos los activos',
  Any: 'Cualquiera',
  Live: 'En vivo',
  Delayed: 'Retrasado',
  'Last available': 'Último disponible',
  Stale: 'Obsoleto',
  Unavailable: 'No disponible',
  'Transaction type': 'Tipo de operación',
  'FX rate to base': 'Tipo de cambio a la base',
  'FX rate date': 'Fecha del tipo de cambio',
  'FX target currency': 'Divisa de destino del cambio',
  'FX target amount': 'Importe de destino del cambio',
  'External reference': 'Referencia externa',
  'Settlement date': 'Fecha de liquidación',
  'e.g. EUR': 'p. ej. EUR',
  'e.g. European ETFs': 'p. ej. ETF europeos',
  'e.g. XETRA': 'p. ej. XETRA',

  // --- Dynamic UI fragments used by templates ---
  '{count} rows': '{count} filas',
  'Rows {from}–{to}': 'Filas {from}–{to}',
  '· {count} unpriced': '· {count} sin precio',
  '· {count} missing': '· {count} faltantes',
  '· {count} corrected': '· {count} corregidas',
  'Fundamentals as of {date}': 'Datos fundamentales a fecha de {date}',
  'Latest {price} {currency}': 'Último {price} {currency}',
  'Price history for {name}': 'Historial de precios de {name}',
  'Exclude row {number}': 'Excluir fila {number}',
  'Created a {source} valuation for {name} at {price} {currency}. {detail}':
    'Se creó una valoración {source} de {name} a {price} {currency}. {detail}',
  'A manual valuation already exists for this date. Replace it with the market price?':
    'Ya existe una valoración manual para esta fecha. ¿Sustituirla por el precio de mercado?',
  'A buy correction quantity must be negative.':
    'La cantidad de una corrección de compra debe ser negativa.',
  'A sale reversal quantity must be positive.':
    'La cantidad de una reversión de venta debe ser positiva.',
  'Cached prices updated.': 'Precios en caché actualizados.',
  'Rates updated.': 'Tipos actualizados.',
  'These are not received cash.': 'No son efectivo recibido.',
  'Portfolio restored.': 'Cartera restaurada.',
  'Portfolio archived.': 'Cartera archivada.',
  'Financial account created.': 'Cuenta financiera creada.',
  'Financial account updated.': 'Cuenta financiera actualizada.',
  'Financial account restored.': 'Cuenta financiera restaurada.',
  'Financial account archived.': 'Cuenta financiera archivada.',
  'Asset updated.': 'Activo actualizado.',
  'Transaction appended to the ledger.': 'Operación añadida al libro mayor.',
  'Correction recorded as an append-only adjustment.':
    'Corrección registrada como ajuste de solo adición.',
  'Manual valuation saved.': 'Valoración manual guardada.',
  'Manual FX rate saved.': 'Tipo de cambio manual guardado.',
  'Quotes refreshed. {detail}': 'Cotizaciones actualizadas. {detail}',
  'Market FX refreshed. {detail}': 'Tipos de cambio de mercado actualizados. {detail}',
  'Announced dividends refreshed. {detail}': 'Dividendos anunciados actualizados. {detail}',
  'Portfolio created.': 'Cartera creada.',
  'Asset created in the catalog.': 'Activo creado en el catálogo.',

  Excluded: 'Excluida',
  Invalid: 'No válida',
  Duplicate: 'Duplicada',
  Ready: 'Lista',
  derived: 'derivada',
  Required: 'Obligatorio',
  '1 (not required)': '1 (no obligatorio)',
  'Negative, e.g. -2': 'Negativo, p. ej. -2',
  'Positive, e.g. 2': 'Positivo, p. ej. 2',

  // --- Client and authentication errors ---
  'Could not reach the server. Check your connection and try again.':
    'No se pudo contactar con el servidor. Comprueba tu conexión e inténtalo de nuevo.',
  'Request failed ({status}).': 'La solicitud falló ({status}).',
  'Invalid authentication code.': 'Código de autenticación no válido.',
  'Authentication required.': 'Se requiere autenticación.',
  'Authentication is not configured.': 'La autenticación no está configurada.',
  'Too many authentication attempts. Try again later.':
    'Demasiados intentos de autenticación. Inténtalo más tarde.',
  'Backup codes have already been issued for this account.':
    'Ya se han emitido códigos de respaldo para esta cuenta.',

  // --- Domain validation messages returned by the API ---
  'A buy requires a quantity.': 'Una compra requiere una cantidad.',
  'A correction cannot predate the original transaction.':
    'Una corrección no puede ser anterior a la operación original.',
  'A manual FX rate to the portfolio base currency is required.':
    'Se requiere un tipo de cambio manual a la divisa base de la cartera.',
  'A manual valuation already exists for this date. Confirm overwriting it before applying a market price.':
    'Ya existe una valoración manual para esta fecha. Confirma la sobrescritura antes de aplicar un precio de mercado.',
  'A negative correction cannot extend a sale; record a new sell transaction instead.':
    'Una corrección negativa no puede ampliar una venta; registra una nueva operación de venta.',
  'A negative quantity correction is only supported for a BUY transaction.':
    'Una corrección de cantidad negativa solo se admite para una operación BUY.',
  'A positive quantity correction is only supported for reversing a sale.':
    'Una corrección de cantidad positiva solo se admite para revertir una venta.',
  'A positive quantity correction must reference a sale.':
    'Una corrección de cantidad positiva debe referenciar una venta.',
  'A quantity adjustment requires a unit price or gross amount.':
    'Un ajuste de cantidad requiere un precio unitario o un importe bruto.',
  'A quantity correction must have a cash effect equal to the reversal of the corrected gross and fees.':
    'Una corrección de cantidad debe tener un efecto en efectivo igual a la reversión del bruto y las comisiones corregidos.',
  'A quantity correction must reference an existing transaction.':
    'Una corrección de cantidad debe referenciar una operación existente.',
  'A quantity correction requires the original transaction.':
    'Una corrección de cantidad requiere la operación original.',
  'A sale reversal cannot be applied after later disposals because FIFO history would be misattributed; record a new compensating transaction instead.':
    'Una reversión de venta no puede aplicarse después de ventas posteriores porque el historial FIFO se atribuiría mal; registra una nueva operación compensatoria.',
  'A sell requires a quantity.': 'Una venta requiere una cantidad.',
  'A total valuation requires a total value.': 'Una valoración total requiere un valor total.',
  'A transaction with the same external reference and values already exists.':
    'Ya existe una operación con la misma referencia externa y los mismos valores.',
  'A transaction with this external reference already exists with different values.':
    'Ya existe una operación con esta referencia externa pero con valores distintos.',
  'A unit valuation requires a unit price.': 'Una valoración unitaria requiere un precio unitario.',
  'A valuation currency must match the position currency.':
    'La divisa de la valoración debe coincidir con la divisa de la posición.',
  'A valuation must use the asset quote currency.':
    'La valoración debe usar la divisa de cotización del activo.',
  'ADJUSTMENT transactions must be created through the dedicated correction endpoint.':
    'Las operaciones ADJUSTMENT deben crearse mediante el endpoint específico de correcciones.',
  'Allocation scale must be an integer from 0 to 20.':
    'La escala de asignación debe ser un entero de 0 a 20.',
  'Allocation weights cannot be negative.': 'Los pesos de asignación no pueden ser negativos.',
  'Allocation weights must sum to more than zero.':
    'Los pesos de asignación deben sumar más de cero.',
  'An adjustment cannot itself be corrected.': 'Un ajuste no puede corregirse a sí mismo.',
  'An adjustment must reference the transaction it corrects.':
    'Un ajuste debe referenciar la operación que corrige.',
  'An asset is required for this transaction type.':
    'Se requiere un activo para este tipo de operación.',
  'An asset position cannot mix cost currencies.':
    'Una posición de activo no puede mezclar divisas de coste.',
  'An asset with this ISIN already exists.': 'Ya existe un activo con este ISIN.',
  'Archived assets cannot be added to a watchlist.':
    'No se pueden añadir activos archivados a una lista de seguimiento.',
  'Asset name is required.': 'El nombre del activo es obligatorio.',
  'Asset name is too long.': 'El nombre del activo es demasiado largo.',
  'Asset not found.': 'Activo no encontrado.',
  'Asset transactions must use the asset quote currency.':
    'Las operaciones de activos deben usar la divisa de cotización del activo.',
  'At least one allocation weight is required.': 'Se requiere al menos un peso de asignación.',
  'Buy and sell transactions require an asset.':
    'Las operaciones de compra y venta requieren un activo.',
  'CSV file is too large for a single import.':
    'El archivo CSV es demasiado grande para una sola importación.',
  'Cannot add transactions to an archived financial account.':
    'No se pueden añadir operaciones a una cuenta financiera archivada.',
  'Cannot add transactions to an archived portfolio.':
    'No se pueden añadir operaciones a una cartera archivada.',
  'Cannot change watchlists in an archived portfolio.':
    'No se pueden cambiar las listas de seguimiento en una cartera archivada.',
  'Cannot correct transactions in an archived financial account.':
    'No se pueden corregir operaciones en una cuenta financiera archivada.',
  'Cannot correct transactions in an archived portfolio.':
    'No se pueden corregir operaciones en una cartera archivada.',
  'Cannot divide money by zero.': 'No se puede dividir dinero entre cero.',
  'Country must be a two-letter code.': 'El país debe ser un código de dos letras.',
  'Currency is required.': 'La divisa es obligatoria.',
  'Disposal quantity must be positive.': 'La cantidad de venta debe ser positiva.',
  'Excluded by the user.': 'Excluida por el usuario.',
  'FX currencies must be different.': 'Las divisas del cambio deben ser distintas.',
  'FX rate must be positive.': 'El tipo de cambio debe ser positivo.',
  'FX rate not found.': 'Tipo de cambio no encontrado.',
  'FX rate to base must be 1 when the transaction currency is the base currency.':
    'El tipo de cambio a la base debe ser 1 cuando la divisa de la operación es la divisa base.',
  'FX rate to base must be 1 when the valuation is already in the base currency.':
    'El tipo de cambio a la base debe ser 1 cuando la valoración ya está en la divisa base.',
  'FX rate to base must be positive.': 'El tipo de cambio a la base debe ser positivo.',
  'FX target amount must equal the source amount multiplied by the FX rate.':
    'El importe de destino debe ser igual al importe de origen multiplicado por el tipo de cambio.',
  'FX target currency is required.': 'La divisa de destino es obligatoria.',
  'FX target currency must differ from the source.':
    'La divisa de destino debe ser distinta de la de origen.',
  'Financial account not found in this portfolio.':
    'Cuenta financiera no encontrada en esta cartera.',
  'Financial account not found.': 'Cuenta financiera no encontrada.',
  'Fiscal year start must use MM-DD.': 'El inicio del ejercicio fiscal debe usar MM-DD.',
  'Gross amount must equal absolute quantity multiplied by unit price.':
    'El importe bruto debe ser igual al valor absoluto de la cantidad multiplicado por el precio unitario.',
  'Gross amount must equal quantity multiplied by unit price.':
    'El importe bruto debe ser igual a la cantidad multiplicada por el precio unitario.',
  'History start date must be before the end date.':
    'La fecha de inicio del historial debe ser anterior a la fecha de fin.',
  'ISIN must be a 12-character identifier.': 'El ISIN debe ser un identificador de 12 caracteres.',
  'Invalid row.': 'Fila no válida.',
  'Money values must share a currency.': 'Los importes deben compartir la misma divisa.',
  'No cached market quote exists for this asset. Refresh market data first.':
    'No existe una cotización de mercado en caché para este activo. Actualiza primero los datos de mercado.',
  'Only an ADJUSTMENT transaction can reference a corrected transaction.':
    'Solo una operación ADJUSTMENT puede referenciar una operación corregida.',
  'Open lots for this asset use a different currency.':
    'Los lotes abiertos de este activo usan una divisa distinta.',
  'Portfolio not found.': 'Cartera no encontrada.',
  'Provide at least one adjustment quantity, gross amount or cash effect.':
    'Indica al menos una cantidad de ajuste, un importe bruto o un efecto en efectivo.',
  'Provide at least one field to update.': 'Indica al menos un campo que actualizar.',
  'Provide exactly one authentication method.': 'Indica exactamente un método de autenticación.',
  'Sale reversals cannot exceed the quantity sold by the original transaction.':
    'Las reversiones de venta no pueden superar la cantidad vendida en la operación original.',
  'The account currency cannot be changed once transactions exist; historical rows keep the currency they were recorded with.':
    'La divisa de la cuenta no se puede cambiar una vez existen operaciones; las filas históricas conservan la divisa con la que se registraron.',
  'The base currency cannot be changed once transactions or valuations exist; historical rows preserve their original base currency.':
    'La divisa base no se puede cambiar una vez existen operaciones o valoraciones; las filas históricas conservan su divisa base original.',
  'The correction exceeds the quantity still held from the corrected acquisition.':
    'La corrección supera la cantidad que aún se mantiene de la adquisición corregida.',
  'The disposal could not be fully allocated.': 'La venta no se pudo asignar por completo.',
  'The disposal exceeds the quantity held in this account.':
    'La venta supera la cantidad mantenida en esta cuenta.',
  'The ledger changed repeatedly while the transaction was being validated; retry the request.':
    'El libro mayor cambió repetidamente mientras se validaba la operación; reintenta la solicitud.',
  'The original sale lot is no longer available.':
    'El lote de venta original ya no está disponible.',
  'The portfolio base currency changed while the transaction was being validated; retry the request.':
    'La divisa base de la cartera cambió mientras se validaba la operación; reintenta la solicitud.',
  'The sale reversal could not restore the requested quantity.':
    'La reversión de venta no pudo restaurar la cantidad solicitada.',
  'This asset is already in the watchlist.': 'Este activo ya está en la lista de seguimiento.',
  'Total value is not allowed for a unit valuation.':
    'El valor total no está permitido en una valoración unitaria.',
  'Total value is required for a total valuation.':
    'El valor total es obligatorio en una valoración total.',
  'Transaction to correct was not found.': 'No se encontró la operación que corregir.',
  'Unit price is not allowed for a total valuation.':
    'El precio unitario no está permitido en una valoración total.',
  'Unit price is required for a unit valuation.':
    'El precio unitario es obligatorio en una valoración unitaria.',
  'Unrecognised date; use YYYY-MM-DD or DD/MM/YYYY.':
    'Fecha no reconocida; usa AAAA-MM-DD o DD/MM/AAAA.',
  'Unsupported asset type.': 'Tipo de activo no admitido.',
  'Unsupported financial account type.': 'Tipo de cuenta financiera no admitido.',
  'Unsupported transaction type.': 'Tipo de operación no admitido.',
  'Valuation not found.': 'Valoración no encontrada.',
  'Valuation total value must be positive.': 'El valor total de la valoración debe ser positivo.',
  'Valuation unit price is required.': 'El precio unitario de la valoración es obligatorio.',
  'Valuation unit price must be positive.':
    'El precio unitario de la valoración debe ser positivo.',
  'Value is not a canonical decimal string.': 'El valor no es una cadena decimal canónica.',
  'Value must be finite.': 'El valor debe ser finito.',
  'Watchlist item not found.': 'Elemento de la lista de seguimiento no encontrado.',
  'Watchlist not found.': 'Lista de seguimiento no encontrada.',
  'Withholding tax cannot exceed the gross amount.':
    'La retención fiscal no puede superar el importe bruto.',
};
