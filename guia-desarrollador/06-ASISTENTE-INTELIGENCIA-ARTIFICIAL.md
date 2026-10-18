# 06 - Asistente de Inteligencia Artificial Híbrido (Ollama & Google Gemini)

## 1. Visión General
El módulo [`backend/src/modules/ai-assistant/`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/ai-assistant/) implementa un motor cognitivo híbrido para modelado visual de software, soportando tanto inferencia local soberana (**Ollama**) como procesamiento cloud multimodal (**Google Gemini / Vertex AI**).

Soporta dos modalidades de interacción principales:
1. **Generación y Mutación en Lenguaje Natural (Texto)**: Procesa instrucciones para crear o modificar diagramas UML existentes (añadir entidades, atributos tipados, métodos y relaciones).
2. **Visión Computacional y Reconocimiento de Bocetos (Multimodal)**: Captura fotos de pizarras o bocetos a mano alzada mediante cámara web o subida de imagen, abstrayendo clases, atributos, métodos y asociaciones en nodos digitales del lienzo.

---

## 2. Arquitectura de Servicios Especializados

El subsistema está desacoplado en tres servicios de alta cohesión:

1. **`AiAssistantService`**:
   - Orquestador central. Gestiona el enrutamiento según la variable `AI_PROVIDER` (`ollama` o `vertex`), controla timeouts, logs de auditoría y fallback de contingencia.
   - **Inferencia Local (Ollama)**: Conecta con un servidor Ollama (`http://localhost:11434`) ejecutando `qwen2.5:3b` para mutaciones estructurales sin salida de datos a la red externa.
   - **Cloud Multimodal (Google Gemini / Vertex AI)**: Utiliza `gemini-2.5-flash` para visión computacional y análisis semántico de alta complejidad.

2. **`AiAstMutationService`**:
   - Responsable exclusivo de la deserialización, validación semántica de esquemas JSON y aplicación atómica de mutaciones sobre el AST (`UmlNodeAst[]` y `UmlConnectionAst[]`).
   - Evita corrupciones en el diagrama asegurando que los identificadores de nodos y conexiones sean consistentes antes de persistir.

3. **`AiLayoutCalculatorService`**:
   - Motor geométrico de distribución espacial.
   - Calcula coordenadas `(x, y)` inteligentes para nuevos nodos y clases creados por el asistente, evitando solapamientos y preservando la legibilidad visual del lienzo.


---

## 3. Prompts de Sistema e Ingeniería Inversa

Ubicados en [`backend/src/modules/ai-assistant/prompts/`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/ai-assistant/prompts/).

El modelo está instruido estrictamente como un **Arquitecto de Software Senior**:
1. **Reglas de Normalización**: Aplica 3FN en modelos relacionales y buenas prácticas de POO (Alta cohesión, bajo acoplamiento, encapsulamiento).
2. **Esquema de Salida Estricto (JSON Schema)**: El LLM tiene prohibido responder con texto libre o explicaciones superfluas en las llamadas de generación; devuelve un JSON estructurado que mapea directamente a `UmlNodeAst[]` y `UmlConnectionAst[]`.
3. **Distribución Espacial Automática**: Calcula posiciones `(x, y)` inteligentes para que los nodos no queden superpuestos en el lienzo al generarse.

---

## 4. Endpoints REST del Asistente IA

| Método | Endpoint | Payload | Descripción |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/ai-assistant/generate-diagram` | `{ prompt, diagramType }` | Genera un diagrama UML completo a partir de una descripción en lenguaje natural |
| `POST` | `/api/ai-assistant/analyze-sketch` | `{ imageBase64, diagramType }` | Procesa una imagen o captura de cámara web y extrae el AST del diagrama |
| `POST` | `/api/ai-assistant/suggest-attributes` | `{ className, context }` | Sugiere atributos y métodos idiomáticos para una clase específica |
| `POST` | `/api/ai-assistant/chat` | `{ message, conversationHistory }` | Chat conversacional interactivo para dudas metodológicas y de ingeniería de software |

---

## 5. Manejo de Errores y Degradación Elegante
- Si la cuota de la API de Gemini se agota o la clave no está configurada, el servicio responde con mensajes claros y sugerencias estructuradas sin provocar caídas en el servidor.
- Los payloads de imágenes se validan para rechazar formatos no soportados y limitar el tamaño a un máximo de 10 MB.
