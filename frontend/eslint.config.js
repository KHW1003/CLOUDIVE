import js from '@eslint/js'
import hooks from 'eslint-plugin-react-hooks'
import { defineConfig, globalIgnores } from 'eslint/config'
import tseslint from 'typescript-eslint'

export default defineConfig([
  globalIgnores(['dist', 'src/api/schema.d.ts', 'src/features/city/three.js']),
  js.configs.recommended,
  tseslint.configs.recommended,
  hooks.configs.flat.recommended,
])
