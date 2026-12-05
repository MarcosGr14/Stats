# Stats

Stats es una aplicación web local para organizar el catálogo de **Fan Choice**, registrar evaluaciones semanales y consultar clasificaciones individuales y de temporada.

## Propósito

La aplicación reúne en un solo lugar a los participantes, sus nominaciones por categoría y el historial de resultados. Está pensada para que dos votantes permanentes puedan evaluar a los competidores y revisar cómo evolucionan durante una temporada.

## Funciones del producto

- Catálogo Fan Choice con 274 idols: integrantes de 43 grupos y subunidades, Hearts2Hearts y 10 solistas, organizados por género y grupo.
- Retratos WebP con fuente registrada para los perfiles que tienen imagen disponible; los demás muestran su avatar de respaldo.
- Temas claro y oscuro, con opción automática según el dispositivo.
- Identidad visual Stats aplicada al encabezado, favicon e iconos de instalación.
- Aplicación PWA instalable en móvil y escritorio, con interfaz y recursos estáticos disponibles tras la primera carga, incluso sin conexión.
- Fichas de participantes con búsqueda, filtros, grupos, imágenes, tags, archivo y perfil histórico.
- Nominación independiente por temporada: cada participante puede quedar sin categoría hasta que se decida en cuáles competirá.
- Lista semanal breve de nominados compartida por categoría, más acceso opcional al catálogo completo para descubrir nuevos talentos.
- Evaluación semanal abierta en cualquiera de las seis categorías, aunque el participante todavía no compita oficialmente en ella.
- La nominación y la evaluación semanal sirven para reunir evidencia; no inscriben automáticamente al idol en una categoría. La clasificación requiere cumplir los criterios de semanas, promedio y evidencia, además de la confirmación independiente de P1 y P2 en la revisión trimestral.
- Dos votos independientes (P1 y P2): P1 entrega y bloquea su evaluación antes de que P2 comience; al entregar ambas, se pueden comparar. El cierre semanal requiere las dos entregas.
- Evidencia con tipo y enlace, tags descriptivos, nota breve y hasta cinco Standouts por votante en cada semana.
- Resultados semanales en vivo y oficiales, con puntuación, posiciones, empates, diferencias altas y un recap de debuts, mejoras y desacuerdos.
- Estadísticas por periodo, categoría, género, grupo y votante, con tendencias y métricas descriptivas.
- Clasificación gradual por categoría: estado y progreso visibles en el perfil, requisitos configurables, revisión trimestral con confirmación de P1 y P2, y pausa de participación que conserva el historial.
- Clasificación de temporada con resultados por categoría y género, provisionales, podios y puntuaciones explicables. Solo las categorías confirmadas participan en el ranking anual.
- Hall of Fame con ganadores, ranking completo, puntuaciones y métricas congeladas al cerrar cada temporada.
- Historial semanal filtrable por temporada o como todos los tiempos. Las estadísticas también permiten elegir una temporada concreta o el acumulado general.
- Copias de seguridad portátiles con validación de integridad, imágenes incluidas y recuperación ante datos dañados.

## Temporadas y participación

Cada temporada anual agrupa sus propias semanas de votación y se identifica por año. Antes de archivarla, hay que cerrar la semana abierta para congelar sus resultados completos. Al cerrar una temporada, Stats guarda resultados, rankings, criterios y estados en el Hall of Fame; la siguiente abre vacía, sin semanas ni categorías clasificadas. Las semanas anteriores siguen disponibles en su temporada y en el filtro general de todos los tiempos. La evaluación semanal está abierta para descubrir talento en cualquier categoría; una nominación o evaluación solo reúne evidencia y no clasifica automáticamente al participante. Por defecto, una categoría queda lista para revisión al reunir tres semanas completas con votos de ambos evaluadores, promedio mínimo de 4,2 sobre 6 y evidencia de al menos dos tipos distintos. Los tres criterios se ajustan por categoría en Datos. En los cierres trimestrales, P1 y P2 confirman la entrada de forma independiente. La clasificación inicia el puntaje anual desde ese momento; las evaluaciones anteriores quedan en el historial y no se suman retroactivamente a la carrera por el título. También puede pausarse y retomarse en una revisión posterior. Las etiquetas y el historial semanal se conservan al empezar otra temporada.

La clasificación oficial requiere al menos cinco semanas evaluadas por categoría. La puntuación de temporada combina rendimiento promedio (40%), tasa de victorias (25%), apariciones en el Top 3 (20%) y votos Standout (15%). Los resultados provisionales se muestran por separado hasta cumplir ese mínimo. La puntuación general combina el 95% de la mejor categoría elegible con el 5% de la segunda, cuando existe.

Las semanas siguen el calendario ISO de lunes a domingo en la zona horaria de Panamá. Una semana abierta muestra resultados en vivo; tras la entrega de P1 y P2 puede cerrarse y sus resultados pasan a ser oficiales. Solo puede existir una semana abierta a la vez. Reabrirla inicia una nueva ronda y retira las entregas anteriores, manteniendo sus votos para edición.

## Votación

P1 y P2 evalúan por separado a cada participante en cada categoría. Mientras una evaluación está en curso, la otra nota y sus tags quedan ocultos en la interfaz. La entrega es una barrera de flujo local: no equivale a autenticación de identidad. Las valoraciones aportan 3 puntos por Standout, 2 por Impressed, 1 por Good y 0 por Normal. “Sin evaluar” significa que no hay voto guardado. Cada votante tiene un máximo global de cinco Standouts por semana, y puede adjuntar tipo de evidencia, enlace, hasta tres tags de motivo y una nota breve por voto. Cada categoría muestra una guía breve para compartir los criterios. Los tags recurrentes resumen observaciones, pero no agregan puntos automáticamente.

Los rankings semanales ordenan por puntos y usan como segundo criterio configurable la cantidad de evaluadores o los Standouts; el otro criterio queda tercero. Si persiste el empate, conserva la misma posición de competición, por ejemplo 1, 1, 3. Los resultados distinguen Semana, Clasificación y Temporada, además de categorías y géneros.

## Datos y privacidad

Stats funciona sin cuenta ni servidor de aplicación. P1 y P2 son confirmaciones separadas en la misma instancia local, no identidades autenticadas. El estado del catálogo, temporadas y votaciones se guarda localmente en el navegador; las fotos personalizadas se guardan en su almacenamiento local. La PWA almacena en caché la interfaz y recursos estáticos, nunca las solicitudes de datos de la temporada; los registros locales siguen en los almacenes del navegador. Los retratos predeterminados del catálogo forman parte de los recursos del producto y tienen sus páginas de origen registradas junto a los archivos. Los datos personales no se sincronizan automáticamente entre navegadores o equipos. La sincronización del repositorio de GitHub corresponde al código y sus recursos, no a los datos personales de la aplicación.

La función de backup permite exportar e importar el estado y las imágenes en un archivo JSON. Antes de restaurar, la aplicación valida el contenido y permite revisar el reemplazo.

## Tecnología

La interfaz utiliza HTML semántico, CSS adaptable y JavaScript nativo del navegador. Usa `localStorage` para el estado estructurado y las preferencias visuales, `IndexedDB` para fotos personalizadas, Web Crypto para comprobar la integridad de los backups, las APIs de archivos del navegador para exportar e importar datos, y Service Worker más Web App Manifest para instalación y uso sin conexión. Las tipografías de marca son Unbounded y Onest; la aplicación no requiere framework ni backend.

La interfaz está en español, se adapta a móvil y escritorio y contempla navegación por teclado, etiquetas accesibles, estados vacíos y movimiento reducido.
