import React from 'react'
import {createRoot} from 'react-dom/client'
import {Welcome,Language} from './base'
import './style.css'
function App(){
 const [lang,set]=React.useState(Number(localStorage.lang||0))
 const [panel,show]=React.useState('')
 return <main><div className="langtop"><Language lang={lang} change={v=>{set(v);localStorage.lang=v}}/></div><Welcome lang={lang} setup={()=>show('OpenAI Chat Completions')} folder={()=>show('Workspace')} enter={()=>show('Aether')}/>{panel&&<dialog open><button onClick={()=>show('')}>{panel} (M0)</button></dialog>}</main>
}
createRoot(document.getElementById('root')!).render(<App/>)
