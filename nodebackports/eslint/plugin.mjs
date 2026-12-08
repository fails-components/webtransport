import { fileURLToPath } from 'node:url'
import nodeCore from './eslint-plugin-node-core.js'

nodeCore.RULES_DIR = fileURLToPath(new URL('./rules', import.meta.url))

export default nodeCore
