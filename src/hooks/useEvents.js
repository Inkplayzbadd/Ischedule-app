import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  activeBackend,
  createEvent,
  deleteEvent,
  listEvents,
  sanitizeEvent,
  updateEvent,
} from '../data/eventsRepository';
import { sortEvents } from '../utils/date';

let tempCounter = 0;
function tempId() {
  tempCounter += 1;
  return `tmp-${Date.now()}-${tempCounter}`;
}

/**
 * Owns the event list and mirrors every mutation locally for instant feedback,
 * rolling back if the backend rejects the change.
 */
export function useEvents() {
  const [events, setEvents] = useState([]);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [source, setSource] = useState(activeBackend());
  const [notice, setNotice] = useState('');
  const [lastSync, setLastSync] = useState(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async (options) => {
    try {
      const result = await listEvents(options);
      if (!mounted.current) return result;
      setEvents(sortEvents(result.events));
      setSource(result.source);
      setStatus('ready');
      setLastSync(new Date());
      if (result.error) {
        setNotice(
          result.source === 'cache'
            ? 'Supabase unavailable — showing your cached events.'
            : 'Could not load events.',
        );
      } else {
        setNotice('');
      }
      return result;
    } catch (error) {
      if (!mounted.current) return { events: [], source: 'local', error };
      setStatus('error');
      setNotice('Could not load your events.');
      return { events: [], source: 'local', error };
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const addEvent = useCallback(async (input) => {
    const clean = sanitizeEvent(input);
    const placeholder = {
      ...clean,
      id: tempId(),
      title: clean.title || 'New event',
      createdAt: null,
      _pending: true,
    };

    setEvents((prev) => sortEvents([...prev, placeholder]));

    try {
      const created = await createEvent(input);
      if (!mounted.current) return created;
      setEvents((prev) =>
        sortEvents(prev.map((e) => (e.id === placeholder.id ? created : e))),
      );
      setLastSync(new Date());
      return created;
    } catch (error) {
      if (!mounted.current) throw error;
      setEvents((prev) => prev.filter((e) => e.id !== placeholder.id));
      throw error;
    }
  }, []);

  const editEvent = useCallback(async (input) => {
    let previous = null;
    const clean = sanitizeEvent(input);

    setEvents((prev) => {
      previous = prev.find((e) => e.id === input.id) || null;
      return sortEvents(
        prev.map((e) =>
          e.id === input.id ? { ...e, ...clean, id: input.id, _pending: true } : e,
        ),
      );
    });

    try {
      const updated = await updateEvent(input);
      if (!mounted.current) return updated;
      setEvents((prev) =>
        sortEvents(prev.map((e) => (e.id === input.id ? updated : e))),
      );
      setLastSync(new Date());
      return updated;
    } catch (error) {
      if (!mounted.current) throw error;
      setEvents((prev) =>
        sortEvents(
          prev.map((e) => (e.id === input.id ? previous || e : e)),
        ),
      );
      throw error;
    }
  }, []);

  const removeEvent = useCallback(async (id) => {
    let removed = null;

    setEvents((prev) => {
      removed = prev.find((e) => e.id === id) || null;
      return prev.filter((e) => e.id !== id);
    });

    try {
      await deleteEvent(id);
      if (!mounted.current) return;
      setLastSync(new Date());
    } catch (error) {
      if (!mounted.current) throw error;
      setEvents((prev) =>
        removed ? sortEvents([...prev, removed]) : prev,
      );
      throw error;
    }
  }, []);

  const byDate = useMemo(() => {
    const map = {};
    for (const event of events) {
      (map[event.date] = map[event.date] || []).push(event);
    }
    return map;
  }, [events]);

  const dismissNotice = useCallback(() => setNotice(''), []);

  return {
    events,
    byDate,
    status,
    source,
    notice,
    lastSync,
    refresh,
    addEvent,
    editEvent,
    removeEvent,
    dismissNotice,
  };
}
