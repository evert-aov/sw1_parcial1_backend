# 06 - Asistente de Inteligencia Artificial (Google Gemini 2.0)

## 1. Visión General
El módulo [`backend/src/modules/ai-assistant/`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/ai-assistant/) integra capacidades cognitivas avanzadas de modelado de software mediante la API oficial de **Google Gemini** (`@google/genai`).

Soporta dos modalidades de interacción:
1. **Generación por Lenguaje Natural (Texto)**: Describe requisitos de software o historias de usuario y el asistente genera la arquitectura y el diagrama UML completo.
2. **Visión Computacional y Reconocimiento de Bocetos (Multimodal)**: Captura fotos de pizarras o diagramas dibujados a mano alzada en papel mediante la cámara web o subida de imagen, reconociendo clases, atributos, métodos y asociaciones para reconstruirlos en nodos digitales en el lienzo.

---

## 2. Configuración y Cliente Gemini

Implementado en [`AiAssistantService`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/ai-assistant/services/ai-assistant.service.ts):
- Se inicializa con la variable de entorno `GEMINI_API_KEY`.
- Utiliza los modelos de última generación:
  - **`gemini-2.0-flash`**: Optimizado para baja latencia en respuestas conversacionales y sugerencias de atributos.
  - **`gemini-1.5-pro`** (o equivalente): Usado para análisis arquitectónicos profundos y reconocimiento de visión computacional complejo.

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
