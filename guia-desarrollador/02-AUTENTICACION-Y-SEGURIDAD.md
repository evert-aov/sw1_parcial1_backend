# 02 - Autenticación y Seguridad

## 1. Arquitectura de Autenticación
El subsistema de autenticación está implementado en [`backend/src/modules/auth/`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/auth/) y utiliza **JSON Web Tokens (JWT)** con estrategia **Bearer Token** conforme al estándar RFC 7519.

```
┌──────────────┐                  ┌────────────────────┐                  ┌────────────────────┐
│   Cliente    │                  │   AuthController   │                  │    AuthService     │
└──────┬───────┘                  └─────────┬──────────┘                  └─────────┬──────────┘
       │                                    │                                       │
       │ POST /api/auth/login {email, pass} │                                       │
       │───────────────────────────────────>│                                       │
       │                                    │ login(loginDto)                       │
       │                                    │──────────────────────────────────────>│
       │                                    │                                       │ 1. Buscar usuario por email
       │                                    │                                       │ 2. Comparar bcrypt(password, hash)
       │                                    │                                       │ 3. Firmar JWT con payload
       │                                    │<──────────────────────────────────────│
       │                                    │  { accessToken, user }                │
       │<───────────────────────────────────│                                       │
       │  HTTP 200 { success: true, data }  │                                       │
```

---

## 2. Componentes Clave

### 1. `JwtAuthGuard` (`src/common/guards/jwt-auth.guard.ts`)
- Registrado como un **Guard Global** (`APP_GUARD`) en `app.module.ts`.
- **Estrategia Zero-Trust**: Todas las rutas en la aplicación requieren autenticación a menos que se anoten explícitamente con el decorador `@Public()`.
- Extrae el token de la cabecera HTTP:
  ```http
  Authorization: Bearer <token_jwt>
  ```
- Si el token es válido y no ha expirado, monta la información en `request.user`. Si no es válido, rechaza de inmediato con `401 Unauthorized`.

### 2. Decorador `@Public()` (`src/common/decorators/public.decorator.ts`)
- Utiliza `SetMetadata('isPublic', true)`.
- Usado en los endpoints de login y registro para eximirlos de la verificación de token:
  ```typescript
  @Public()
  @Post('login')
  async login(@Body() dto: LoginDto) { ... }
  ```

### 3. Decorador `@CurrentUser()` (`src/common/decorators/current-user.decorator.ts`)
- Inyecta directamente el objeto del usuario autenticado en los métodos de los controladores:
  ```typescript
  @Get('profile')
  async getProfile(@CurrentUser() user: UserPayload) {
    return this.authService.getProfile(user.id);
  }
  ```

### 4. Hashing Criptográfico con `Bcrypt`
- Las contraseñas nunca se almacenan en texto plano.
- En el registro (`register`), la contraseña se procesa con:
  ```typescript
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash(dto.password, salt);
  ```
- En el inicio de sesión (`login`), se valida con:
  ```typescript
  const isValid = await bcrypt.compare(dto.password, user.password_hash);
  if (!isValid) throw new UnauthorizedException('Credenciales inválidas');
  ```

---

## 3. Endpoints REST de Autenticación

| Método | Endpoint | Acceso | DTO Entrada | Respuesta Exitosa |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | `@Public()` | [`RegisterDto`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/auth/dtos/register.dto.ts) | `{ accessToken, user }` (HTTP 201) |
| `POST` | `/api/auth/login` | `@Public()` | [`LoginDto`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/auth/dtos/login.dto.ts) | `{ accessToken, user }` (HTTP 200) |
| `GET` | `/api/auth/profile` | Protegido | Ninguno (usa token) | Perfil completo del usuario (HTTP 200) |
| `PUT` | `/api/auth/profile` | Protegido | [`UpdateProfileDto`](file:///mnt/datos/uagrm/8vo_semestre/sw1/parcial_1/backend/src/modules/auth/dtos/update-profile.dto.ts) | Perfil actualizado (HTTP 200) |

---

## 4. Estructura del Payload JWT
El token JWT firmado contiene las siguientes claims estándar:
```json
{
  "sub": "b2f6b8c9-7d34-4b58-96f3-1cf098a87261",
  "email": "desarrollador@uagrm.edu.bo",
  "fullName": "Kanon de Géminis",
  "iat": 1773600000,
  "exp": 1774204800
}
```
- Tiempo de vida por defecto: **7 días** (`7d`).
- Puede configurarse mediante la variable de entorno `JWT_EXPIRATION`.
