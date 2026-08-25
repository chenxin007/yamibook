import { createRoot } from 'react-dom/client';
import App from './App';
import { initMessageBridge } from '../lib/bridge';
import styles from './styles.css?inline';

// 宿主元素 id，防止重复注入
const HOST_ID = 'yamibook-root';

function mount() {
  if (document.getElementById(HOST_ID)) return;

  const host = document.createElement('div');
  host.id = HOST_ID;
  // 宿主容器不拦截鼠标事件；内部遮罩/窗口自行通过 pointer-events 控制。
  // 使用 important 抵御页面 CSS 对宿主元素的干扰。
  host.style.setProperty('all', 'initial', 'important');
  host.style.setProperty('position', 'fixed', 'important');
  host.style.setProperty('inset', '0', 'important');
  host.style.setProperty('z-index', '2147483647', 'important');
  host.style.setProperty('pointer-events', 'none', 'important');

  // 使用 Shadow DOM 隔离样式，避免被页面 CSS 污染
  const shadow = host.attachShadow({ mode: 'open' });

  const styleEl = document.createElement('style');
  styleEl.textContent = styles;
  shadow.appendChild(styleEl);

  const mountPoint = document.createElement('div');
  mountPoint.id = 'yamibook-app';
  shadow.appendChild(mountPoint);

  document.documentElement.appendChild(host);
  createRoot(mountPoint).render(<App />);
}

// 初始化消息桥（响应 ping / toggle），随后挂载 React
initMessageBridge();
mount();
