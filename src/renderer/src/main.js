import { createApp } from 'vue'
import App from './App.vue'
import './style.css'

const app = createApp(App)

app.config.errorHandler = (err, instance, info) => {
  console.error('[Vue Error]', err.message, '\nInfo:', info, '\nStack:', err.stack)
}

try {
  app.mount('#app')
} catch (e) {
  console.error('[Vue Mount Error]', e)
  document.getElementById('app').innerHTML = `<pre style="color:red;padding:20px;">${e.stack || e.message}</pre>`
}
