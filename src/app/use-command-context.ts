import {useShallow} from 'zustand/react/shallow';
import {useEditor} from './store';
import {commandContextFromState} from './command-availability';

/** Shallow-stabilized context avoids triggering the entire menubar on every
 * hover, selection outline or pointer preview state update. */
export function useCommandContext(){
  return useEditor(useShallow(commandContextFromState));
}
