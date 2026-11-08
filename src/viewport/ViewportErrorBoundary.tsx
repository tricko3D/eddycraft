import {Component,type ErrorInfo,type ReactNode} from 'react';
import {useEditor} from '../app/store';
import {reportAppEvent} from '../app/app-logging';

export function viewportFailureMessage(error:unknown):string {
  return error instanceof Error ? (error.message||error.name) : String(error);
}

/** Isolates React/R3F render failures from the assembly document and panels.
 * An error only unmounts the Canvas; the Zustand project and undo history
 * remain untouched. Native process and GPU-context crashes require separate
 * handling and are not caught by React error boundaries. */
export class ViewportErrorBoundary extends Component<
  {children:ReactNode},
  {error:unknown;failed:boolean}
> {
  state:{error:unknown;failed:boolean}={error:null,failed:false};

  static getDerivedStateFromError(error:unknown){
    return {error,failed:true};
  }

  componentDidCatch(error:unknown,info:ErrorInfo){
    // An interrupted pointer gesture must not strand the camera orbit lock.
    const editor=useEditor.getState();
    editor.cancelPlacementGesture();
    editor.setWireHandleDragging(false);
    reportAppEvent('ERROR','viewport-render',
      `${viewportFailureMessage(error)}\n${info.componentStack??''}`);
  }

  render(){
    if(this.state.failed){
      return <section className="viewport-recovery" role="alert">
        <strong>3D viewport stopped rendering</strong>
        <p>Your project remains loaded. The failure has been recorded in the
          application log. Retrying restarts only the 3D viewport.</p>
        <details><summary>Technical details</summary>
          <pre>{viewportFailureMessage(this.state.error)}</pre>
        </details>
        <button type="button" onClick={()=>this.setState({error:null,failed:false})}>
          Retry 3D viewport
        </button>
      </section>;
    }
    return this.props.children;
  }
}
