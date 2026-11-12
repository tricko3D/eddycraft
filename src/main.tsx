import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './app/App';
import { installAppErrorReporting } from './app/app-logging';
import { installNativeContextMenuGuard } from './app/native-context-menu';
import { installDevtoolsShortcut } from './app/devtools-shortcut';
import './styles.css';
import {initializeTheme} from './app/theme-preferences';

initializeTheme();
installAppErrorReporting();
const disposeInspectorShortcut=installDevtoolsShortcut();
const disposeContextMenuGuard=installNativeContextMenuGuard();
if (import.meta.hot) import.meta.hot.dispose(()=>{
  disposeContextMenuGuard();
  disposeInspectorShortcut();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><App /></React.StrictMode>,
);
