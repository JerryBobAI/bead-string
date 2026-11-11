import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';

// 穿珠原型无 GLB 预加载，直接挂载；音效在引擎内异步预载，缺失不阻塞
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
