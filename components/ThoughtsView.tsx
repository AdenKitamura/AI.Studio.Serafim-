
import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Thought, Attachment, ThoughtSection, ChecklistItem } from '../types';
import { 
  Brain, Lightbulb, Plus, Trash2, Quote as QuoteIcon, Library, Download, X, User, 
  Link as LinkIcon, File as FileIcon, Globe, Paperclip, Network, BookOpen, Save,
  Image as ImageIcon, FileText, LayoutDashboard, Menu, Mic, Hash, Tag, Folder, ChevronDown, ChevronRight, Search, Check, ListChecks
} from 'lucide-react';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale/ru';
import NavigationPill from './NavigationPill';
import { useBackHandler } from '../hooks/useBackHandler';

interface ThoughtsViewProps {
  thoughts: Thought[];
  onAdd: (content: string, type: 'thought' | 'idea' | 'quote' | 'link' | 'file', tags: string[], metadata?: any) => void;
  onUpdate?: (id: string, updates: Partial<Thought>) => void; 
  onDelete: (id: string) => void;
  onNavigate?: (view: any) => void; 
}

const ThoughtsView: React.FC<ThoughtsViewProps> = ({ thoughts, onAdd, onUpdate, onDelete, onNavigate }) => {
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [addType, setAddType] = useState<'thought' | 'link' | 'file'>('thought');
  const [viewingThought, setViewingThought] = useState<Thought | null>(null);
  
  const [newContent, setNewContent] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [tagInput, setTagInput] = useState('');
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [quickItemInputs, setQuickItemInputs] = useState<Record<string, string>>({});
  const [expandedBoughtSections, setExpandedBoughtSections] = useState<Record<string, boolean>>({});
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const diaryFileInputRef = useRef<HTMLInputElement>(null);
  const lastEditTimestampRef = useRef<number>(0);
  const hasUnsavedChangesRef = useRef<boolean>(false);

  const markLocalEdit = () => {
    lastEditTimestampRef.current = Date.now();
    hasUnsavedChangesRef.current = true;
  };

  useBackHandler(!!viewingThought, () => setViewingThought(null));
  useBackHandler(isAdding, () => setIsAdding(false));

  // Derive popular tags from thoughts
  const popularTags = useMemo(() => {
    const tagCounts: Record<string, number> = {};
    thoughts.forEach(t => {
      if (t.tags) {
        t.tags.forEach(tag => {
          const normalizedTag = tag.toLowerCase().trim();
          if (normalizedTag) {
            tagCounts[normalizedTag] = (tagCounts[normalizedTag] || 0) + 1;
          }
        });
      }
    });
    
    return Object.entries(tagCounts)
      .sort((a, b) => b[1] - a[1]) // Sort by frequency desc
      .map(([tag]) => tag);
  }, [thoughts]);

  // Auto-save effect (only when user actually made local changes)
  useEffect(() => {
    if (!viewingThought || !onUpdate || !hasUnsavedChangesRef.current) return;

    const timeoutId = setTimeout(() => {
      hasUnsavedChangesRef.current = false;
      onUpdate(viewingThought.id, {
        content: viewingThought.content,
        notes: viewingThought.notes,
        tags: viewingThought.tags,
        attachments: viewingThought.attachments,
        sections: viewingThought.sections
      });
    }, 500);

    return () => clearTimeout(timeoutId);
  }, [viewingThought, onUpdate]);

  // Sync local viewingThought (title, sections, notes, tags, attachments) when incoming thought changes externally (e.g., AI edits)
  useEffect(() => {
    if (!viewingThought?.id) return;
    const latestThought = thoughts.find(t => t.id === viewingThought.id);
    if (!latestThought) return;

    const syncIfChanged = () => {
      const isDifferent =
        latestThought.content !== viewingThought.content ||
        latestThought.notes !== viewingThought.notes ||
        JSON.stringify(latestThought.sections || []) !== JSON.stringify(viewingThought.sections || []) ||
        JSON.stringify(latestThought.tags || []) !== JSON.stringify(viewingThought.tags || []) ||
        JSON.stringify(latestThought.attachments || []) !== JSON.stringify(viewingThought.attachments || []);

      if (isDifferent) {
        hasUnsavedChangesRef.current = false;
        setViewingThought(latestThought);
      }
    };

    const msSinceLastEdit = Date.now() - lastEditTimestampRef.current;
    if (msSinceLastEdit > 1500) {
      syncIfChanged();
      return;
    }

    const timer = setTimeout(() => {
      if (Date.now() - lastEditTimestampRef.current > 1500) {
        syncIfChanged();
      }
    }, 1500 - msSinceLastEdit + 50);

    return () => clearTimeout(timer);
  }, [thoughts, viewingThought]);

  // Reset active section and local checklist UI drafts when opening a thought
  useEffect(() => {
    if (viewingThought?.id) {
      const firstSectionId = viewingThought.sections?.[0]?.id || 'default';
      setActiveSectionId(firstSectionId);
      setQuickItemInputs({});
      setExpandedBoughtSections({});
    }
  }, [viewingThought?.id]);

  const getEffectiveSections = (thought: Thought): ThoughtSection[] => {
    if (thought.sections && thought.sections.length > 0) {
      return thought.sections;
    }
    return [{ id: 'default', title: 'Заметки', content: thought.notes || '', mode: 'text' }];
  };

  const persistSectionsOptimistic = (nextSections: ThoughtSection[], extraUpdates?: Partial<Thought>) => {
    if (!viewingThought) return;
    lastEditTimestampRef.current = Date.now();
    hasUnsavedChangesRef.current = false;
    const nextThought: Thought = {
      ...viewingThought,
      sections: nextSections,
      ...(extraUpdates || {})
    };
    setViewingThought(nextThought);
    if (onUpdate) {
      onUpdate(viewingThought.id, {
        sections: nextSections,
        ...(extraUpdates || {})
      });
    }
  };

  const handleToggleSectionMode = (sectionId: string, targetMode: 'text' | 'checklist') => {
    if (!viewingThought) return;
    const sections = getEffectiveSections(viewingThought);
    const nextSections = sections.map(sec => {
      if (sec.id !== sectionId) return sec;
      if (targetMode === 'checklist') {
        const hasItems = Array.isArray(sec.items) && sec.items.length > 0;
        if (!hasItems && sec.content?.trim()) {
          const now = Date.now();
          const parsedItems: ChecklistItem[] = sec.content
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(Boolean)
            .map((line, idx) => {
              const checkedMatch = line.match(/^\[([xX])\]\s*(.+)$/);
              if (checkedMatch) {
                return {
                  id: crypto.randomUUID(),
                  text: checkedMatch[2].trim(),
                  checked: true,
                  updatedAt: now + idx
                };
              }
              const cleaned = line.replace(/^(?:[-*•]|\[ \])\s*/, '').trim();
              return {
                id: crypto.randomUUID(),
                text: cleaned || line,
                checked: false,
                updatedAt: now + idx
              };
            });
          return { ...sec, mode: 'checklist' as const, items: parsedItems };
        }
        return { ...sec, mode: 'checklist' as const, items: sec.items || [] };
      }
      return { ...sec, mode: 'text' as const };
    });
    persistSectionsOptimistic(nextSections);
  };

  const handleToggleChecklistItem = (sectionId: string, itemId: string) => {
    if (!viewingThought) return;
    const sections = getEffectiveSections(viewingThought);
    const now = Date.now();
    const nextSections = sections.map(sec => {
      if (sec.id !== sectionId) return sec;
      const items = (sec.items || []).map(item =>
        item.id === itemId ? { ...item, checked: !item.checked, updatedAt: now } : item
      );
      return { ...sec, mode: 'checklist' as const, items };
    });
    persistSectionsOptimistic(nextSections);
  };

  const handleAddChecklistItem = (sectionId: string) => {
    if (!viewingThought) return;
    const raw = (quickItemInputs[sectionId] || '').trim();
    if (!raw) return;
    const sections = getEffectiveSections(viewingThought);
    const now = Date.now();
    const newItem: ChecklistItem = {
      id: crypto.randomUUID(),
      text: raw,
      checked: false,
      updatedAt: now
    };
    const nextSections = sections.map(sec => {
      if (sec.id !== sectionId) return sec;
      return {
        ...sec,
        mode: 'checklist' as const,
        items: [...(sec.items || []), newItem]
      };
    });
    setQuickItemInputs(prev => ({ ...prev, [sectionId]: '' }));
    persistSectionsOptimistic(nextSections);
  };

  const handleDeleteChecklistItem = (sectionId: string, itemId: string) => {
    if (!viewingThought) return;
    const sections = getEffectiveSections(viewingThought);
    const nextSections = sections.map(sec => {
      if (sec.id !== sectionId) return sec;
      return {
        ...sec,
        items: (sec.items || []).filter(item => item.id !== itemId)
      };
    });
    persistSectionsOptimistic(nextSections);
  };

  const handleClearBoughtInSection = (sectionId: string) => {
    if (!viewingThought) return;
    const sections = getEffectiveSections(viewingThought);
    const nextSections = sections.map(sec => {
      if (sec.id !== sectionId) return sec;
      return {
        ...sec,
        items: (sec.items || []).filter(item => !item.checked)
      };
    });
    persistSectionsOptimistic(nextSections);
  };

  const handleClearBoughtInNote = () => {
    if (!viewingThought) return;
    const sections = getEffectiveSections(viewingThought);
    const nextSections = sections.map(sec => ({
      ...sec,
      items: sec.items ? sec.items.filter(item => !item.checked) : sec.items
    }));
    persistSectionsOptimistic(nextSections);
  };

  const handleClose = () => {
      if (viewingThought && onUpdate && hasUnsavedChangesRef.current) {
          hasUnsavedChangesRef.current = false;
          // Force immediate save before closing
          onUpdate(viewingThought.id, {
            content: viewingThought.content,
            notes: viewingThought.notes,
            tags: viewingThought.tags,
            attachments: viewingThought.attachments,
            sections: viewingThought.sections
          });
      }
      setViewingThought(null);
  };

  const handleManualAdd = () => {
    if (!newContent.trim() && !newUrl.trim()) return;
    const tags = tagInput.split(',').map(t => t.trim().toLowerCase()).filter(t => t);
    
    // Extract hashtags from content
    const contentTags = (newContent.match(/#[\wа-яА-Я]+/g) || []).map(t => t.substring(1).toLowerCase());
    const allTags = [...new Set([...tags, ...contentTags])];

    const metadata = addType === 'link' ? { url: newUrl } : undefined;

    onAdd(newContent || newUrl, addType === 'link' ? 'link' : 'thought', allTags, { ...metadata });
    
    resetForm();
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { 
      onAdd(file.name, 'file', [file.type.split('/')[0]], { 
        fileName: file.name, 
        fileType: file.type, 
        fileData: reader.result,
      }); 
      setIsAdding(false); 
    };
    reader.readAsDataURL(file);
  };

  const resetForm = () => { setNewContent(''); setNewUrl(''); setTagInput(''); setIsAdding(false); };

  const handleDiaryAttachment = (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]; if (!file || !viewingThought) return;
      const reader = new FileReader();
      reader.onload = () => { 
        const newAtt: Attachment = { 
          id: crypto.randomUUID(), 
          type: file.type.startsWith('image/') ? 'image' : 'file', 
          content: reader.result as string, 
          name: file.name 
        }; 
        markLocalEdit();
        setViewingThought(prev => prev ? ({ ...prev, attachments: [...(prev.attachments || []), newAtt] }) : null); 
      };
      reader.readAsDataURL(file);
  };

  const openMenu = () => { const menuBtn = document.getElementById('sidebar-trigger'); if(menuBtn) menuBtn.click(); };

  const filteredThoughts = thoughts.filter(t => {
    if (t.type === 'quote') return false; // Exclude quotes (Wisdom Archive)
    
    const matchesTag = activeTag ? t.tags?.includes(activeTag) : true;
    
    const query = searchQuery.toLowerCase();
    const matchesSearch = !query || 
      t.content.toLowerCase().includes(query) || 
      t.notes?.toLowerCase().includes(query) ||
      t.tags?.some(tag => tag.toLowerCase().includes(query)) ||
      t.sections?.some(sec =>
        sec.title?.toLowerCase().includes(query) ||
        sec.content?.toLowerCase().includes(query) ||
        sec.items?.some(item => item.text.toLowerCase().includes(query))
      );

    return matchesTag && matchesSearch;
  });

  // Helper to render text with links
  const renderContentWithLinks = (text: string) => {
    if (!text) return null;
    
    try {
        // Split by URLs or Hashtags
        const parts = text.split(/((?:https?:\/\/[^\s]+)|(?:#[\wа-яА-Я]+))/g);
        
        return parts.map((part, i) => {
          if (part.match(/^https?:\/\//)) {
            return <a key={i} href={part} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="text-blue-500 hover:underline">{part}</a>;
          }
          if (part.match(/^#/)) {
            const tag = part.substring(1).toLowerCase();
            return (
              <span 
                key={i} 
                onClick={(e) => { e.stopPropagation(); setActiveTag(tag); }}
                className={`font-bold cursor-pointer hover:opacity-80 transition-colors ${activeTag === tag ? 'text-[var(--accent)] underline' : 'text-[var(--accent)]'}`}
              >
                {part}
              </span>
            );
          }
          return <span key={i}>{part}</span>;
        });
    } catch (e) {
        return <span>{text}</span>;
    }
  };

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement | HTMLInputElement>) => {
    if (!viewingThought) return;
    const newText = e.target.value;
    
    // Extract tags
    const contentTags = (newText.match(/#[\wа-яА-Я]+/g) || []).map(t => t.substring(1).toLowerCase());
    const existingTags = viewingThought.tags || [];
    const uniqueTags = [...new Set([...existingTags, ...contentTags])];

    markLocalEdit();
    setViewingThought({
      ...viewingThought,
      content: newText,
      tags: uniqueTags
    });
  };

  const addTagToViewingThought = (tag: string) => {
      if (!viewingThought) return;
      const normalizedTag = tag.trim().toLowerCase();
      if (!normalizedTag || viewingThought.tags?.includes(normalizedTag)) return;
      
      markLocalEdit();
      setViewingThought({
          ...viewingThought,
          tags: [...(viewingThought.tags || []), normalizedTag]
      });
  };

  const removeTagFromViewingThought = (tagToRemove: string) => {
      if (!viewingThought) return;
      markLocalEdit();
      setViewingThought({
          ...viewingThought,
          tags: viewingThought.tags?.filter(t => t !== tagToRemove) || []
      });
  };

  return (
    <div className="flex flex-col h-full bg-transparent">
      {/* Header with Search and Tags */}
      <div className="sticky top-0 z-40 app-header-blur border-b border-[var(--border-color)] px-4 sm:px-8 py-4 flex flex-col gap-3 transition-all duration-200" style={{ backgroundColor: 'var(--bg-main)' }}>
        <div className="flex justify-between items-center gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            <button 
              onClick={openMenu}
              className="p-2 rounded-xl bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
              title="Меню"
              aria-label="Меню"
            >
              <Menu size={20} />
            </button>
            <h2 className="text-2xl sm:text-3xl font-black text-[var(--text-main)] tracking-tighter uppercase leading-none">Заметки</h2>
            <div className="p-1.5 rounded-full bg-[var(--bg-item)] border border-[var(--border-color)] text-[var(--text-muted)]">
              <FileText size={16} />
            </div>
          </div>
          
          {/* Search Bar */}
          <div className="flex-1 max-w-md relative">
             <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" size={16} />
             <input 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск заметок..."
                className="w-full bg-[var(--bg-item)] border border-[var(--border-color)] rounded-xl py-2 pl-10 pr-4 text-sm text-[var(--text-main)] outline-none focus:border-[var(--accent)] transition-all"
             />
             {searchQuery && (
                 <button onClick={() => setSearchQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-main)]">
                     <X size={14} />
                 </button>
             )}
          </div>

          <button onClick={() => { setAddType('thought'); setIsAdding(true); }} className="p-2 bg-[var(--accent)] rounded-full text-[var(--text-on-accent)] shadow-lg hover:opacity-90 transition-all shrink-0">
            <Plus size={20} />
          </button>
        </div>
        
        {/* Tags Cloud */}
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1 items-center">
          <button 
              onClick={() => setActiveTag(null)} 
              className={`px-3 py-1.5 rounded-lg flex items-center gap-2 text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap border ${!activeTag ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)] shadow-md' : 'bg-[var(--bg-item)] text-[var(--text-muted)] border-[var(--border-color)] hover:bg-[var(--bg-item)]/80'}`}
          >
              <Globe size={12}/> ВСЕ
          </button>
          
          {popularTags.map(tag => (
            <button 
              key={tag} 
              onClick={() => setActiveTag(activeTag === tag ? null : tag)} 
              className={`px-3 py-1.5 rounded-lg flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider transition-all whitespace-nowrap border ${activeTag === tag ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)] shadow-md' : 'bg-[var(--bg-item)] text-[var(--text-muted)] border-[var(--border-color)] hover:bg-[var(--bg-item)]/80'}`}
            >
              <Hash size={10} className="opacity-50"/> {tag}
            </button>
          ))}
        </div>
      </div>

      {/* Main Content - Masonry or List */}
      <div className="flex-1 overflow-y-auto p-6 no-scrollbar pb-32">
        <div className="columns-1 md:columns-2 lg:columns-3 gap-4 space-y-4">
          {filteredThoughts.map(t => (
            <div key={t.id} onClick={() => { hasUnsavedChangesRef.current = false; lastEditTimestampRef.current = 0; setViewingThought(t); }} className="break-inside-avoid group bg-[var(--bg-item)] border border-[var(--border-color)] rounded-3xl p-6 relative hover:border-[var(--accent)]/30 transition-all cursor-pointer hover:bg-[var(--bg-item)]/80 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <div className={`p-2 rounded-xl bg-[var(--bg-main)] border border-[var(--border-color)] ${t.type === 'link' ? 'text-blue-500' : t.type === 'file' ? 'text-amber-500' : 'text-[var(--accent)]'}`}>
                    {t.type === 'link' ? <LinkIcon size={14}/> : t.type === 'file' ? <FileIcon size={14}/> : <Lightbulb size={14}/>}
                  </div>
                  {t.tags && t.tags.length > 0 && (
                      <span className="text-[10px] font-black uppercase text-[var(--text-muted)] tracking-widest">#{t.tags[0]}</span>
                  )}
                </div>
                <button onClick={(e) => { e.stopPropagation(); onDelete(t.id); }} className="opacity-0 group-hover:opacity-100 p-2 text-[var(--text-muted)] hover:text-rose-500 transition-all">
                  <Trash2 size={14}/>
                </button>
              </div>
              
              {t.type === 'link' ? (
                <div className="block">
                  <p className="text-sm font-bold text-[var(--text-main)] mb-2">{renderContentWithLinks(t.content)}</p>
                  <a href={t.metadata?.url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-[10px] text-blue-500 truncate opacity-60 underline block hover:opacity-100">
                    {t.metadata?.url}
                  </a>
                </div>
              ) : t.type === 'file' ? (
                <div className="flex items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-[var(--text-main)] truncate">{t.content}</p>
                    <p className="text-[10px] text-[var(--text-muted)] uppercase font-black">{t.metadata?.fileType?.split('/')[1] || 'FILE'}</p>
                  </div>
                  <Download size={14} className="text-[var(--text-muted)]"/>
                </div>
              ) : (
                <div>
                  <p className="text-sm text-[var(--text-main)]/80 leading-relaxed font-serif whitespace-pre-wrap">
                    {renderContentWithLinks(t.content)}
                  </p>
                  {(() => {
                    const checklistSections = (t.sections || []).filter(s => s.mode === 'checklist' && Array.isArray(s.items) && s.items.length > 0);
                    if (checklistSections.length === 0) return null;
                    const allItems = checklistSections.flatMap(s => s.items || []);
                    const activeItems = allItems.filter(i => !i.checked);
                    const doneCount = allItems.length - activeItems.length;
                    return (
                      <div className="mt-3 pt-3 border-t border-[var(--border-color)]/60 space-y-1.5">
                        {activeItems.slice(0, 4).map(item => (
                          <div key={item.id} className="flex items-center justify-between gap-2 text-xs text-[var(--text-main)]/80">
                            <span className="flex items-center gap-2 truncate">
                              <span className="w-3.5 h-3.5 rounded border border-[var(--accent)]/60 shrink-0 inline-block" />
                              <span className="truncate">{item.text}</span>
                            </span>
                            {item.quantity && (
                              <span className="text-[10px] font-bold text-[var(--accent)] bg-[var(--bg-main)] px-1.5 py-0.5 rounded border border-[var(--border-color)] shrink-0">
                                {item.quantity}
                              </span>
                            )}
                          </div>
                        ))}
                        {activeItems.length > 4 && (
                          <p className="text-[10px] font-bold text-[var(--text-muted)]">
                            + ещё {activeItems.length - 4}
                          </p>
                        )}
                        {doneCount > 0 && (
                          <p className="text-[10px] font-bold text-[var(--text-muted)] opacity-75">
                            Куплено: {doneCount} / {allItems.length}
                          </p>
                        )}
                      </div>
                    );
                  })()}
                </div>
              )}
              
              {t.tags && t.tags.length > 0 && (
                <div className="mt-4 pt-4 border-t border-[var(--border-color)] flex flex-wrap gap-1">
                  {t.tags.map(tag => (
                    <span 
                      key={tag} 
                      onClick={(e) => { e.stopPropagation(); setActiveTag(tag === activeTag ? null : tag); }}
                      className={`text-[9px] font-bold cursor-pointer transition-colors ${activeTag === tag ? 'text-[var(--text-on-accent)] bg-[var(--accent)] px-2 py-0.5 rounded-md' : 'text-[var(--accent)] hover:underline'}`}
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <NavigationPill 
        currentView="thoughts"
        onNavigate={onNavigate!}
        onOpenMenu={openMenu}
        toolL={{ icon: <LinkIcon size={22} />, onClick: () => { setAddType('link'); setIsAdding(true); } }}
        toolR={{ icon: <Plus size={22} />, onClick: () => { setAddType('thought'); setIsAdding(true); } }}
      />

      {/* Add Modal */}
      {isAdding && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto animate-in fade-in" onClick={resetForm}>
          <div className="bg-[#0d0d0d] w-full max-w-md my-auto max-h-[90dvh] overflow-y-auto p-6 sm:p-8 rounded-[2.5rem] border border-[var(--border-color)] shadow-2xl animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
            <div className="flex justify-between items-center mb-6">
              <h3 className="text-lg font-black uppercase tracking-tighter text-[var(--text-main)]">Новая Идея</h3>
              <button onClick={resetForm} className="text-[var(--text-muted)] hover:text-[var(--text-main)] cursor-pointer"><X size={22}/></button>
            </div>
            
            <div className="flex bg-[var(--bg-item)] p-1 rounded-2xl mb-6 border border-[var(--border-color)]">
              {[{ id: 'thought', label: 'Мысль', icon: <Brain size={14}/> }, { id: 'link', label: 'Ссылка', icon: <LinkIcon size={14}/> }, { id: 'file', label: 'Файл', icon: <Paperclip size={14}/> }].map(opt => (
                <button key={opt.id} onClick={() => setAddType(opt.id as any)} className={`flex-1 py-3 rounded-xl flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-widest transition-all cursor-pointer ${addType === opt.id ? 'bg-[var(--accent)] text-[var(--text-on-accent)] shadow-sm' : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'}`}>
                  {opt.icon} {opt.label}
                </button>
              ))}
            </div>

            <div className="space-y-4">
              {addType === 'file' ? (
                <div onClick={() => fileInputRef.current?.click()} className="w-full py-12 border-2 border-dashed border-[var(--border-color)] rounded-[2rem] flex flex-col items-center justify-center cursor-pointer hover:border-[var(--accent)] hover:bg-[var(--bg-item)] transition-all">
                  <Paperclip size={32} className="text-[var(--text-muted)] mb-4" />
                  <p className="text-xs font-bold text-[var(--text-muted)] uppercase tracking-widest">Кликни для загрузки</p>
                  <input ref={fileInputRef} type="file" className="hidden" onChange={handleFileUpload} />
                </div>
              ) : (
                <>
                  {addType === 'link' && (
                    <input autoFocus value={newUrl} onChange={e => setNewUrl(e.target.value)} placeholder="URL ссылки..." className="w-full bg-[var(--bg-item)] border border-[var(--border-color)] rounded-2xl p-4 text-sm text-[var(--text-main)] focus:border-[var(--accent)] outline-none"/>
                  )}
                  <textarea 
                    autoFocus={addType === 'thought'} 
                    value={newContent} 
                    onChange={e => setNewContent(e.target.value)} 
                    placeholder={addType === 'link' ? "Заголовок..." : "Суть идеи... Используйте #теги"} 
                    className="w-full bg-[var(--bg-item)] border border-[var(--border-color)] rounded-2xl p-4 text-sm text-[var(--text-main)] min-h-[120px] focus:border-[var(--accent)] outline-none resize-none"
                  />
                  <div className="flex gap-2">
                    <input value={tagInput} onChange={e => setTagInput(e.target.value)} placeholder="Теги (через запятую)..." className="flex-1 bg-[var(--bg-item)] border border-[var(--border-color)] rounded-2xl p-4 text-sm text-[var(--text-main)] focus:border-[var(--accent)] outline-none"/>
                  </div>
                  <button onClick={handleManualAdd} className="w-full py-4 bg-[var(--accent)] text-[var(--text-on-accent)] rounded-2xl font-black uppercase tracking-widest shadow-xl shadow-[var(--accent)]/20 active:scale-95 transition-all cursor-pointer">
                    Добавить
                  </button>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Edit/View Modal - Auto-save enabled */}
      {viewingThought && typeof document !== 'undefined' && createPortal(
          <div className="fixed inset-0 z-[1000] bg-[var(--bg-main)]/95 backdrop-blur-2xl flex flex-col animate-in slide-in-from-bottom-10" style={{ backgroundColor: 'var(--bg-main)' }}>
              <div className="p-6 border-b border-[var(--border-color)] flex justify-between items-center">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-[var(--bg-item)] text-[var(--accent)] rounded-xl border border-[var(--border-color)]">
                    <BookOpen size={20}/>
                  </div>
                  <div>
                    <h2 className="text-lg font-black text-[var(--text-main)]">Дневник Идеи</h2>
                    <div className="flex items-center gap-2 mt-1">
                       <span className="text-[10px] text-emerald-500 flex items-center gap-1 animate-pulse">
                         <Save size={10} /> Авто-сохранение
                       </span>
                    </div>
                  </div>
                </div>
                <button onClick={handleClose} className="p-3 bg-[var(--bg-item)] text-[var(--text-muted)] hover:text-[var(--text-main)] rounded-xl border border-[var(--border-color)]">
                  <X size={18}/>
                </button>
              </div>
              
              <div className="flex-1 overflow-y-auto p-6 max-w-3xl mx-auto w-full">
                <div className="mb-6">
                   <textarea 
                      value={viewingThought.content} 
                      onChange={handleContentChange} 
                      className="w-full bg-transparent text-3xl font-black text-[var(--text-main)] outline-none border-b border-[var(--border-color)] pb-4 resize-none overflow-hidden placeholder-[var(--text-muted)]/30" 
                      placeholder="Заголовок идеи..." 
                      rows={1}
                      style={{ height: 'auto', minHeight: '60px' }}
                      onInput={(e) => {
                        e.currentTarget.style.height = 'auto';
                        e.currentTarget.style.height = e.currentTarget.scrollHeight + 'px';
                      }}
                   />
                   
                   {/* Tags Management Section */}
                   <div className="mt-4 flex flex-wrap items-center gap-2">
                       {viewingThought.tags?.map(tag => (
                           <span key={tag} className="px-2 py-1 rounded-md bg-[var(--bg-item)] border border-[var(--border-color)] text-[10px] font-bold uppercase text-[var(--text-muted)] flex items-center gap-1 group">
                               #{tag}
                               <button onClick={() => removeTagFromViewingThought(tag)} className="hover:text-rose-500"><X size={10}/></button>
                           </span>
                       ))}
                       <div className="relative flex items-center">
                           <Hash size={12} className="absolute left-2 text-[var(--text-muted)]"/>
                           <input 
                               placeholder="Добавить тег..." 
                               className="bg-transparent border border-[var(--border-color)] rounded-md pl-6 pr-2 py-1 text-[10px] font-bold uppercase text-[var(--text-main)] outline-none focus:border-[var(--accent)] w-32"
                               onKeyDown={(e) => {
                                   if (e.key === 'Enter') {
                                       addTagToViewingThought(e.currentTarget.value);
                                       e.currentTarget.value = '';
                                   }
                               }}
                           />
                       </div>
                   </div>
                </div>

                {viewingThought.type === 'link' && (
                  <a href={viewingThought.metadata?.url} target="_blank" className="flex items-center gap-2 text-blue-500 mb-6 bg-blue-500/10 p-3 rounded-xl hover:bg-blue-500/20 transition-colors border border-blue-500/20">
                    <LinkIcon size={16} /> {viewingThought.metadata?.url}
                  </a>
                )}

                <div className="mb-8">
                  <div className="flex items-center gap-2 mb-4 overflow-x-auto no-scrollbar pb-2">
                    {(viewingThought.sections && viewingThought.sections.length > 0 ? viewingThought.sections : [{ id: 'default', title: 'Заметки', content: viewingThought.notes || '', mode: 'text' as const }]).map((section, idx) => {
                      const activeCount = section.mode === 'checklist' ? (section.items || []).filter(i => !i.checked).length : 0;
                      return (
                        <button
                          key={section.id}
                          onClick={() => {
                             if (!viewingThought.sections || viewingThought.sections.length === 0) {
                               setViewingThought({
                                 ...viewingThought,
                                 sections: [{ id: 'default', title: 'Заметки', content: viewingThought.notes || '', mode: 'text' }]
                               });
                             }
                             setActiveSectionId(section.id);
                          }}
                          className={`px-4 py-2 rounded-xl text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-all border flex items-center gap-1.5 cursor-pointer ${
                            (activeSectionId === section.id || (!activeSectionId && idx === 0)) 
                              ? 'bg-[var(--accent)] text-[var(--text-on-accent)] border-[var(--accent)] shadow-md' 
                              : 'bg-[var(--bg-item)] text-[var(--text-muted)] border-[var(--border-color)] hover:bg-[var(--bg-item)]/80'
                          }`}
                        >
                          {section.mode === 'checklist' && <ListChecks size={13} />}
                          <span>{section.title}</span>
                          {section.mode === 'checklist' && activeCount > 0 && (
                            <span className="opacity-75 text-[10px]">({activeCount})</span>
                          )}
                        </button>
                      );
                    })}
                    <button 
                      onClick={() => {
                        const newSection: ThoughtSection = { id: crypto.randomUUID(), title: 'Новый раздел', content: '', mode: 'text' };
                        const currentSections = viewingThought.sections && viewingThought.sections.length > 0
                          ? viewingThought.sections
                          : [{ id: 'default', title: 'Заметки', content: viewingThought.notes || '', mode: 'text' as const }];
                        markLocalEdit();
                        setViewingThought({
                          ...viewingThought,
                          sections: [...currentSections, newSection]
                        });
                        setActiveSectionId(newSection.id);
                      }}
                      className="px-3 py-2 rounded-xl bg-[var(--bg-item)] text-[var(--text-muted)] hover:text-[var(--text-main)] border border-[var(--border-color)] transition-all cursor-pointer"
                    >
                      <Plus size={14} />
                    </button>
                  </div>

                  {(() => {
                    const sections = getEffectiveSections(viewingThought);
                    const activeSection = sections.find(s => s.id === activeSectionId) || sections[0];
                    
                    if (!activeSection) return null; // Extra safety

                    const sectionMode: 'text' | 'checklist' = activeSection.mode === 'checklist' ? 'checklist' : 'text';
                    const sectionItems = activeSection.items || [];
                    const activeItems = sectionItems.filter(it => !it.checked);
                    const checkedItems = sectionItems.filter(it => it.checked);
                    const totalCheckedInNote = sections.reduce(
                      (acc, sec) => acc + (sec.items ? sec.items.filter(it => it.checked).length : 0),
                      0
                    );
                    const isBoughtExpanded = Boolean(expandedBoughtSections[activeSection.id]);

                    return (
                      <div className="animate-in fade-in slide-in-from-bottom-2 duration-300">
                        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                          <input 
                            value={activeSection.title || ''}
                            onChange={(e) => {
                              const newSections = sections.map(s => s.id === activeSection.id ? { ...s, title: e.target.value } : s);
                              markLocalEdit();
                              setViewingThought({ ...viewingThought, sections: newSections });
                            }}
                            className="bg-transparent text-xs font-black uppercase text-[var(--text-muted)] tracking-widest outline-none flex-1 min-w-[140px] hover:text-[var(--text-main)] focus:text-[var(--accent)] transition-colors"
                            placeholder="НАЗВАНИЕ РАЗДЕЛА"
                          />

                          <div className="flex items-center bg-[var(--bg-item)] p-1 rounded-xl border border-[var(--border-color)] shrink-0">
                            <button
                              type="button"
                              onClick={() => handleToggleSectionMode(activeSection.id, 'text')}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer ${
                                sectionMode === 'text'
                                  ? 'bg-[var(--accent)] text-[var(--text-on-accent)] shadow-sm'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                              }`}
                            >
                              <FileText size={12} />
                              Текст
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleSectionMode(activeSection.id, 'checklist')}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer ${
                                sectionMode === 'checklist'
                                  ? 'bg-[var(--accent)] text-[var(--text-on-accent)] shadow-sm'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-main)]'
                              }`}
                            >
                              <ListChecks size={12} />
                              Чек-лист
                            </button>
                          </div>
                        </div>

                        {sectionMode === 'checklist' ? (
                          <div className="space-y-3">
                            {/* Active checklist items */}
                            <div className="space-y-2">
                              {activeItems.length === 0 && checkedItems.length === 0 && (
                                <div className="py-8 text-center rounded-2xl border border-dashed border-[var(--border-color)] text-xs font-bold uppercase tracking-widest text-[var(--text-muted)]/70">
                                  Список пуст — добавьте первый пункт ниже
                                </div>
                              )}

                              {activeItems.map(item => (
                                <div
                                  key={item.id}
                                  role="button"
                                  tabIndex={0}
                                  onClick={() => handleToggleChecklistItem(activeSection.id, item.id)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter' || e.key === ' ') {
                                      e.preventDefault();
                                      handleToggleChecklistItem(activeSection.id, item.id);
                                    }
                                  }}
                                  className="w-full min-h-[52px] px-4 py-3 rounded-2xl bg-[var(--bg-item)] border border-[var(--border-color)] hover:border-[var(--accent)]/40 active:scale-[0.99] transition-all flex items-center gap-3.5 cursor-pointer select-none group"
                                >
                                  <span className="w-6 h-6 rounded-lg border-2 border-[var(--accent)]/60 bg-[var(--bg-main)] flex items-center justify-center shrink-0 transition-colors group-hover:border-[var(--accent)]" />
                                  <span className="flex-1 min-w-0 text-sm sm:text-base font-medium text-[var(--text-main)] break-words">
                                    {item.text}
                                  </span>
                                  {item.quantity && (
                                    <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-[var(--bg-main)] border border-[var(--border-color)] text-[var(--accent)] shrink-0">
                                      {item.quantity}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteChecklistItem(activeSection.id, item.id);
                                    }}
                                    className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 transition-colors shrink-0 cursor-pointer"
                                    title="Удалить пункт"
                                    aria-label="Удалить пункт"
                                  >
                                    <X size={15} />
                                  </button>
                                </div>
                              ))}
                            </div>

                            {/* Quick input at bottom of active list */}
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                handleAddChecklistItem(activeSection.id);
                              }}
                              className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-[var(--bg-item)]/60 border border-dashed border-[var(--border-color)] focus-within:border-[var(--accent)] focus-within:bg-[var(--bg-item)] transition-all"
                            >
                              <Plus size={16} className="text-[var(--accent)] shrink-0" />
                              <input
                                value={quickItemInputs[activeSection.id] || ''}
                                onChange={(e) =>
                                  setQuickItemInputs(prev => ({
                                    ...prev,
                                    [activeSection.id]: e.target.value
                                  }))
                                }
                                placeholder="+ Добавить пункт..."
                                enterKeyHint="done"
                                className="flex-1 bg-transparent text-sm sm:text-base text-[var(--text-main)] placeholder-[var(--text-muted)]/60 outline-none py-1.5"
                              />
                              {(quickItemInputs[activeSection.id] || '').trim() && (
                                <button
                                  type="submit"
                                  className="px-3 py-1.5 rounded-xl bg-[var(--accent)] text-[var(--text-on-accent)] text-[10px] font-black uppercase tracking-wider shrink-0 cursor-pointer"
                                >
                                  Добавить
                                </button>
                              )}
                            </form>

                            {/* Collapsible spoiler Куплено (N) + Clear bought */}
                            {checkedItems.length > 0 && (
                              <div className="pt-2 border-t border-[var(--border-color)]/60">
                                <div className="flex items-center justify-between gap-2 mb-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedBoughtSections(prev => ({
                                        ...prev,
                                        [activeSection.id]: !prev[activeSection.id]
                                      }))
                                    }
                                    className="flex items-center gap-1.5 py-1.5 text-xs font-black uppercase tracking-wider text-[var(--text-muted)] hover:text-[var(--text-main)] transition-colors cursor-pointer"
                                  >
                                    {isBoughtExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                                    <span>Куплено ({checkedItems.length})</span>
                                  </button>

                                  <div className="flex items-center gap-3">
                                    <button
                                      type="button"
                                      onClick={() => handleClearBoughtInSection(activeSection.id)}
                                      className="text-[10px] font-black uppercase tracking-wider text-rose-400 hover:text-rose-500 transition-colors cursor-pointer"
                                    >
                                      Очистить купленное
                                    </button>
                                    {totalCheckedInNote > checkedItems.length && (
                                      <button
                                        type="button"
                                        onClick={handleClearBoughtInNote}
                                        className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)] hover:text-rose-500 transition-colors cursor-pointer"
                                      >
                                        Во всей заметке ({totalCheckedInNote})
                                      </button>
                                    )}
                                  </div>
                                </div>

                                {isBoughtExpanded && (
                                  <div className="space-y-1.5 animate-in fade-in duration-200">
                                    {checkedItems.map(item => (
                                      <div
                                        key={item.id}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => handleToggleChecklistItem(activeSection.id, item.id)}
                                        onKeyDown={(e) => {
                                          if (e.key === 'Enter' || e.key === ' ') {
                                            e.preventDefault();
                                            handleToggleChecklistItem(activeSection.id, item.id);
                                          }
                                        }}
                                        className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-[var(--bg-item)]/40 border border-[var(--border-color)]/60 hover:border-[var(--accent)]/30 active:scale-[0.99] transition-all flex items-center gap-3.5 cursor-pointer select-none"
                                      >
                                        <span className="w-6 h-6 rounded-lg bg-[var(--accent)] text-[var(--text-on-accent)] flex items-center justify-center shrink-0">
                                          <Check size={14} strokeWidth={3} />
                                        </span>
                                        <span className="flex-1 min-w-0 text-sm sm:text-base text-[var(--text-muted)] line-through break-words">
                                          {item.text}
                                        </span>
                                        {item.quantity && (
                                          <span className="px-2 py-0.5 rounded-lg text-xs font-bold bg-[var(--bg-main)]/60 border border-[var(--border-color)]/60 text-[var(--text-muted)] line-through shrink-0">
                                            {item.quantity}
                                          </span>
                                        )}
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            handleDeleteChecklistItem(activeSection.id, item.id);
                                          }}
                                          className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-rose-500 transition-colors shrink-0 cursor-pointer"
                                          title="Удалить пункт"
                                          aria-label="Удалить пункт"
                                        >
                                          <X size={15} />
                                        </button>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        ) : (
                          <textarea 
                            value={activeSection.content || ''} 
                            onChange={(e) => {
                              const newSections = sections.map(s => s.id === activeSection.id ? { ...s, content: e.target.value } : s);
                              markLocalEdit();
                              setViewingThought({ 
                                ...viewingThought, 
                                sections: newSections,
                                notes: activeSection.id === 'default' ? e.target.value : viewingThought.notes 
                              });
                            }} 
                            className="w-full h-[40vh] bg-transparent text-lg text-[var(--text-main)] outline-none resize-none leading-relaxed font-serif placeholder-[var(--text-muted)]/30" 
                            placeholder="Пишите здесь... Используйте #теги" 
                          />
                        )}

                        <div className="flex justify-end mt-3">
                           <button 
                             onClick={() => {
                               if (confirm('Удалить этот раздел?')) {
                                 const newSections = sections.filter(s => s.id !== activeSection.id);
                                 // Ensure we don't end up with empty sections
                                 if (newSections.length === 0) {
                                     newSections.push({ id: 'default', title: 'Заметки', content: '', mode: 'text' });
                                 }
                                 markLocalEdit();
                                 setViewingThought({ ...viewingThought, sections: newSections, notes: newSections[0]?.content || '' });
                                 setActiveSectionId(newSections[0].id);
                               }
                             }}
                             className="text-[10px] text-[var(--text-muted)] hover:text-rose-500 uppercase font-bold tracking-widest cursor-pointer"
                           >
                             Удалить раздел
                           </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <div className="flex justify-between items-center mb-4 border-t border-[var(--border-color)] pt-6">
                    <label className="text-[10px] font-black uppercase text-[var(--text-muted)] tracking-widest">Материалы</label>
                    <div className="flex items-center gap-3">
                      <button onClick={() => diaryFileInputRef.current?.click()} className="text-[10px] font-bold uppercase text-[var(--accent)] hover:text-[var(--text-main)] transition-colors">
                        + Загрузить файл
                      </button>
                    </div>
                    <input type="file" ref={diaryFileInputRef} className="hidden" onChange={handleDiaryAttachment} />
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                    {viewingThought.attachments?.map((att, idx) => (
                      <div key={idx} className="flex items-center gap-3 p-3 bg-[var(--bg-item)] rounded-xl border border-[var(--border-color)]">
                        {att.type === 'image' ? <ImageIcon size={20} className="text-purple-500"/> : <FileText size={20} className="text-[var(--text-muted)]"/>}
                        <span className="text-xs font-bold text-[var(--text-main)] truncate flex-1">{att.name}</span>
                        <button onClick={() => { markLocalEdit(); setViewingThought({...viewingThought, attachments: viewingThought.attachments?.filter((_, i) => i !== idx)}); }} className="text-[var(--text-muted)] hover:text-rose-500">
                          <X size={14}/>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
          </div>,
          document.body
      )}
    </div>
  );
};

export default ThoughtsView;
