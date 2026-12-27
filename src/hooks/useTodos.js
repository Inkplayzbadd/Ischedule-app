import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  activeTodoBackend,
  createTodo,
  deleteTodo,
  listTodos,
  sanitizeTodo,
  setTodoCompleted,
  updateTodo,
} from '../data/todosRepository';

let tempCounter = 0;
function tempId() {
  tempCounter += 1;
  return `tmp-todo-${Date.now()}-${tempCounter}`;
}

function sortTodos(todos) {
  return [...todos].sort((a, b) => {
    const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (aTime !== bTime) return aTime - bTime;
    return String(a.title || '').localeCompare(String(b.title || ''));
  });
}

/**
 * Owns the todo list and mirrors every mutation locally for instant feedback,
 * rolling back if the backend rejects the change.
 */
export function useTodos({ lazy = false } = {}) {
  const [todos, setTodos] = useState([]);
  const [status, setStatus] = useState(lazy ? 'idle' : 'loading');
  const [source, setSource] = useState(activeTodoBackend());
  const [notice, setNotice] = useState('');
  const [lastSync, setLastSync] = useState(null);
  const [activated, setActivated] = useState(!lazy);

  const mounted = useRef(true);
  const todosRef = useRef([]);

  useEffect(() => {
    mounted.current = true;
    todosRef.current = todos;
  }, [todos]);

  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );

  const applyTodos = useCallback((nextTodos) => {
    const sorted = sortTodos(nextTodos);
    todosRef.current = sorted;
    setTodos(sorted);
  }, []);

  const refresh = useCallback(async (options) => {
    try {
      if (mounted.current) setStatus('loading');
      const result = await listTodos(options);
      if (!mounted.current) return result;
      applyTodos(result.todos);
      setSource(result.source);
      setStatus('ready');
      setLastSync(new Date());
      setNotice(
        result.error
          ? result.source === 'cache'
            ? 'Supabase unavailable — showing your cached tasks.'
            : 'Could not load your tasks.'
          : '',
      );
      return result;
    } catch (error) {
      if (!mounted.current) return { todos: [], source: 'local', error };
      setStatus('error');
      setNotice('Could not load your tasks.');
      return { todos: [], source: 'local', error };
    }
  }, [applyTodos]);

  // Lazy pages fetch nothing until first activated (see App switchView):
  // the initial Schedule page makes exactly one database call.
  const activate = useCallback(() => setActivated(true), []);

  useEffect(() => {
    if (activated) refresh();
  }, [activated, refresh]);

  const addTodo = useCallback(
    async (input) => {
      const clean = sanitizeTodo(input);
      const now = new Date().toISOString();
      const placeholder = {
        ...clean,
        id: tempId(),
        completed: false,
        createdAt: now,
        updatedAt: now,
        _pending: true,
      };

      applyTodos([...todosRef.current, placeholder]);

      try {
        const created = await createTodo(input);
        if (!mounted.current) return created;
        applyTodos(
          todosRef.current.map((t) => (t.id === placeholder.id ? created : t)),
        );
        setLastSync(new Date());
        return created;
      } catch (error) {
        if (!mounted.current) throw error;
        applyTodos(todosRef.current.filter((t) => t.id !== placeholder.id));
        throw error;
      }
    },
    [applyTodos],
  );

  const toggleTodo = useCallback(
    async (todo) => {
      const updated = {
        ...todo,
        completed: !todo.completed,
        updatedAt: new Date().toISOString(),
        _pending: true,
      };

      applyTodos(todosRef.current.map((t) => (t.id === todo.id ? updated : t)));

      try {
        const saved = await setTodoCompleted(todo, updated.completed);
        if (!mounted.current) return saved;
        applyTodos(todosRef.current.map((t) => (t.id === todo.id ? saved : t)));
        setLastSync(new Date());
        return saved;
      } catch (error) {
        if (!mounted.current) throw error;
        applyTodos(todosRef.current.map((t) => (t.id === todo.id ? todo : t)));
        throw error;
      }
    },
    [applyTodos],
  );

  const editTodo = useCallback(
    async (todo, input) => {
      const clean = sanitizeTodo(input);
      const updated = {
        ...todo,
        ...clean,
        updatedAt: new Date().toISOString(),
        _pending: true,
      };

      applyTodos(todosRef.current.map((t) => (t.id === todo.id ? updated : t)));

      try {
        const saved = await updateTodo({ ...clean, id: todo.id });
        if (!mounted.current) return saved;
        applyTodos(todosRef.current.map((t) => (t.id === todo.id ? saved : t)));
        setLastSync(new Date());
        return saved;
      } catch (error) {
        if (!mounted.current) throw error;
        applyTodos(todosRef.current.map((t) => (t.id === todo.id ? todo : t)));
        throw error;
      }
    },
    [applyTodos],
  );

  const removeTodo = useCallback(
    async (id) => {
      const removed = todosRef.current.find((t) => t.id === id) || null;
      applyTodos(todosRef.current.filter((t) => t.id !== id));

      try {
        await deleteTodo(id);
        if (!mounted.current) return;
        setLastSync(new Date());
      } catch (error) {
        if (!mounted.current) throw error;
        if (removed) applyTodos([...todosRef.current, removed]);
        throw error;
      }
    },
    [applyTodos],
  );

  const pending = useMemo(() => todos.filter((t) => !t.completed), [todos]);
  const completed = useMemo(() => todos.filter((t) => t.completed), [todos]);

  return {
    todos,
    pending,
    completed,
    status,
    source,
    notice,
    lastSync,
    refresh,
    activate,
    addTodo,
    toggleTodo,
    editTodo,
    removeTodo,
  };
}
