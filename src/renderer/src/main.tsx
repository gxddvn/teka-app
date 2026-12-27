import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geologica/wght.css'
import { App } from './App'
import { LanguageProvider } from './language'
import './styles.css'

// Only the bars for scrolling look different: on a Mac they hide by themselves.
document.documentElement.dataset['system'] = window.teka.system

const container = document.getElementById('root')
if (!container) throw new Error('No #root element in index.html')

createRoot(container).render(
  <StrictMode>
    <LanguageProvider>
      <App />
    </LanguageProvider>
  </StrictMode>,
)
