'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import { GameConfig, DEFAULT_CONFIG } from '@/game/core/types';
import { loadGameConfig, saveGameConfig } from '@/game/core/config-storage';
import { loadSoloSession, saveSoloSession, clearSoloSession, SoloSession } from '@/game/core/solo-storage';
import { normalizeVariantConfig } from '@/game/core/team-rules';
import OnlineLobby from '@/components/online/OnlineLobby';
import HomeScreen, { type HomeDraft } from '@/components/HomeScreen';
import SettingsScreen from '@/components/SettingsScreen';
import { StartupTutorial } from '@/components/Tutorial';
import { sendHello } from '@/game/stats/hello';
import GameScreen from '@/components/GameScreen';
import ScoreBoard from '@/components/ScoreBoard';
import { isNativeApp } from '@/game/native/platform';
import { backTarget, installAndroidBackButton } from '@/game/native/android-back';
import { MonetizationProvider, useMonetization } from '@/game/ads/MonetizationProvider';
import { getAppTally, getGameTally, useAdTallyFlushing, useAppAdblockProbe } from '@/game/ads/app-tally';
import { startCounts } from '@/game/stats/game-ledger';
import AdBanner from '@/components/ads/AdBanner';
import UpdateGate from '@/components/UpdateGate';
import ShareScreen from '@/components/ShareScreen';
import { installSoundUnlock } from '@/game/audio/sounds';
import { SocialProvider, useSocial } from '@/game/social/SocialProvider';
import { setAppActivity } from '@/game/online/app-channel';
import PseudoGate from '@/components/social/PseudoGate';
import TutorialScreen from '@/components/tutorial/TutorialScreen';
import PlayersPanel from '@/components/social/PlayersPanel';
import GamePlayersButton from '@/components/social/GamePlayersButton';
import SocialOverlay from '@/components/social/SocialOverlay';
import ProfileSettings from '@/components/social/ProfileSettings';
import NotificationToggle from '@/components/social/NotificationToggle';

type Screen = 'home' | 'settings' | 'game' | 'scores' | 'online' | 'local' | 'tutorial';
type MenuMode = 'menu' | 'solo' | 'multi';
/**
 * A game that has been configured on its way to the table: "Commencer" opens the
 * rules first, and the launch only happens once the player confirms them.
 */
type PendingStart =
  | { kind: 'solo'; playerCount: 2 | 3 | 4 | 5; teams: boolean }
  | { kind: 'multi'; playerCount: 2 | 3 | 4 | 5; names: string[] };

/** Every game mode needs the server (ads, counter): the provider guards the launches. */
export default function Page() {
  useAdTallyFlushing();
  useAppAdblockProbe();
  useEffect(() => installSoundUnlock(), []);
  // 1.8.3: the Android app shows card counts instead of the opponents' card backs (globals.css).
  useEffect(() => { document.documentElement.toggleAttribute('data-native', isNativeApp()); }, []);
  return <UpdateGate><MonetizationProvider tally={getAppTally()}><SocialProvider><App /></SocialProvider></MonetizationProvider></UpdateGate>;
}

function App() {
  const { adBreak, whenOnline } = useMonetization();
  const [screen, setScreen] = useState<Screen>('home');
  // 1.8.0: players panel opened (the home « Amis » button opens it), and an online game on screen.
  const [panelOpen, setPanelOpen] = useState(false);
  // 1.8.1: during a game the panel has its own state, always folded at first.
  const [gamePanelOpen, setGamePanelOpen] = useState(false);
  const [onlineInGame, setOnlineInGame] = useState(false);
  const [pendingStart, setPendingStart] = useState<PendingStart | null>(null);
  const [menuMode, setMenuMode] = useState<MenuMode>('menu');
  /** Count / names of the setup form, kept when the rules screen opens and closes. */
  const [menuDraft, setMenuDraft] = useState<HomeDraft | null>(null);
  const [config, setConfig] = useState<GameConfig>(DEFAULT_CONFIG);
  const [configLoaded, setConfigLoaded] = useState(false);
  const [playerNames, setPlayerNames] = useState<string[]>([]);
  const [savedSession,setSavedSession]=useState<SoloSession|null>(null);
  const [resumeSession,setResumeSession]=useState<SoloSession|null>(null);
  const [teamMode,setTeamMode]=useState(false);
  const [solo,setSolo]=useState(false);
  const [saveError,setSaveError]=useState('');
  /** 1.7.0 stats: rounds of the current solo game already counted. */
  const countedRounds=useRef(0);
  const persistSolo=useCallback((session:SoloSession)=>{
    const st=session.state;
    if((st.phase==='round_end'||st.phase==='game_end')&&st.roundResults.length>countedRounds.current){
      countedRounds.current=st.roundResults.length;
      const winner=st.roundResults.at(-1)?.winnerId;
      if(winner)getGameTally().add({[`round:${st.config.aiDifficulty}:${winner===st.players[0]?.id?'human':'bot'}`]:1});
    }
    let ok=false;
    try{ok=saveSoloSession(window.localStorage,session);}catch{}
    setSavedSession(session.state.phase==='game_end'?null:session);
    setSaveError(ok?'':'Sauvegarde locale impossible : vérifiez l’espace ou les autorisations du navigateur.');
  },[]);
  const [gameKey, setGameKey] = useState(0);
  const [showShare, setShowShare] = useState(false);
  // Bumped by « Revoir le tutoriel »: remounts the tutorial, which re-reads the preference.
  const [tutorialKey, setTutorialKey] = useState(0);
  const { view: social } = useSocial();
  /** 1.7.0: table of an accepted invitation, joined by the online lobby. */
  const [inviteRoom, setInviteRoom] = useState<string | undefined>();
  // 1.7.0: friends see whether this player is in a solo game.
  useEffect(() => {
    setAppActivity(screen === 'game' ? (solo ? 'solo' : 'local') : 'menu');
  }, [screen, solo]);

  useEffect(() => {
    let active = true;
    const timeout = window.setTimeout(() => {
      if (!active) return;
      try {
        setConfig(loadGameConfig(window.localStorage));
        setSavedSession(loadSoloSession(window.localStorage));
      } catch {
        // Storage can be disabled by the browser/host; gameplay still works.
      } finally {
        setConfigLoaded(true);
      }
      // Player stats: one anonymous « hello » per device and day.
      void sendHello();
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, []);

  useEffect(() => {
    if (!configLoaded) return;
    try {
      saveGameConfig(window.localStorage, config);
    } catch {
      // Local storage is an optional persistence adapter, not a game dependency.
    }
  }, [config, configLoaded]);

  /**
   * Android hardware/gesture back button. The hook is a no-op in a plain
   * browser, so the web build keeps its normal history behaviour; inside the
   * APK, back returns to the menu and only leaves the app from the home screen.
   */
  useEffect(() => installAndroidBackButton(() => {
    const target = backTarget(screen);
    if (!target) return false;
    setPendingStart(null);
    setMenuMode('menu');
    setScreen(target);
    return true;
  }), [screen]);

  /** Actual launch, once the rules have been confirmed. */
  const handleStartSolo = (playerCount: 2 | 3 | 4 | 5, teams=false, rules: GameConfig = config) => {
    if(savedSession && !window.confirm('Commencer une nouvelle partie remplacera la sauvegarde solo. Continuer ?'))return false;
    adBreak(() => {
      setResumeSession(null);setSolo(true);setTeamMode(teams);
      countedRounds.current=0;
      getGameTally().add(startCounts('solo',{...rules,variant:teams?'teams':'classic'}));
      try{clearSoloSession(window.localStorage);}catch{}
      setSavedSession(null);
      const names = ['Vous'];
      const aiNames = ['Amine', 'Karim', 'Yacine', 'Fatima'];
      for (let i = 1; i < playerCount; i++) {
        names.push(aiNames[i - 1]);
      }
      setPlayerNames(names);
      setConfig({ ...rules, playerCount: teams ? 4 : playerCount, lenientOpening: false });
      setGameKey(k => k + 1);
      setScreen('game');
    });
    return true;
  };

  const handleStartMulti = (playerCount: 2 | 3 | 4 | 5, names: string[], rules: GameConfig = config) => {
    adBreak(() => {
      setResumeSession(null);setSolo(false);setTeamMode(false);
      getGameTally().add(startCounts('local',rules));
      setPlayerNames(names);
      // 1.7.0: same-device multiplayer accepts an insufficient opening (the others report it).
      setConfig({ ...rules, playerCount, lenientOpening: true });
      setGameKey(k => k + 1);
      setScreen('game');
    });
  };

  /** "Commencer" always shows the rules of the game before it starts. */
  const requestStart = (start: PendingStart) => {
    setPendingStart(start);
    setMenuMode(start.kind === 'solo' ? 'solo' : 'multi');
    setScreen('settings');
  };

  const saveSettings = (next: GameConfig) => {
    try{setSaveError(saveGameConfig(window.localStorage,next)?'':'Impossible de sauvegarder les paramètres dans ce navigateur.');}catch{setSaveError('Stockage local indisponible.');}
    setConfig(next);
    const start = pendingStart;
    if (!start) { setScreen('home'); return; }
    setPendingStart(null);
    if (start.kind === 'solo') {
      if (!handleStartSolo(start.playerCount, start.teams, next)) setScreen('home');
    } else {
      handleStartMulti(start.playerCount, start.names, next);
    }
  };

  const startLabel = pendingStart
    ? pendingStart.kind === 'solo'
      ? pendingStart.teams
        ? '4 Joueurs — 2 contre 2'
        : `${pendingStart.playerCount} Joueurs`
      : `${pendingStart.playerCount} joueurs · même appareil`
    : '';
  const startDetail = pendingStart
    ? pendingStart.kind === 'solo'
      ? pendingStart.teams
        ? '2 équipes de 2 · votre partenaire est assis face à vous'
        : `Partie classique · vous contre l’IA (${pendingStart.playerCount} sièges)`
      : 'Chacun leur tour · écran « Passe l’appareil » entre les joueurs'
    : '';

  if(!configLoaded)return <div className="h-dvh bg-slate-900 text-white p-6">Chargement…</div>;
  return (
    <div className="app-shell w-full overflow-hidden flex flex-col">
      <div className="app-screen relative flex-1 min-h-0 overflow-hidden">
      {saveError&&<p role="alert" className="fixed top-0 z-50 bg-red-950 text-white p-2 text-xs">{saveError}</p>}
      {(screen === 'home' || screen === 'local') && (
        <HomeScreen
          key={screen === 'local' ? 'local' : 'home'}
          initialMode={screen==='local'?'multi':menuMode}
          draft={menuDraft}
          onDraftChange={setMenuDraft}
          onOnline={()=>whenOnline(()=>setScreen('online'))}
          onResume={savedSession?()=>whenOnline(()=>{countedRounds.current=savedSession.state.roundResults.length;setResumeSession(savedSession);setPlayerNames(savedSession.state.players.map(p=>p.name));setSolo(true);setGameKey(k=>k+1);setScreen('game');}):undefined}
          onStartSolo={(playerCount, teams) => requestStart({ kind: 'solo', playerCount, teams: Boolean(teams) })}
          onStartMulti={(playerCount, names) => requestStart({ kind: 'multi', playerCount, names })}
          onSettings={() => { setPendingStart(null); setMenuMode('menu'); setScreen('settings'); }}
          onShare={() => setShowShare(true)}
          onTutorial={() => setScreen('tutorial')}
          config={config}
        />
      )}
      {screen === 'tutorial' && <TutorialScreen onBack={() => { setMenuMode('menu'); setScreen('home'); }} />}
      {screen === 'online' && <OnlineLobby onInGame={setOnlineInGame} players={<GamePlayersButton onOpen={() => setGamePanelOpen(true)} />} config={config} pseudo={social?.me?.pseudo} inviteRoom={inviteRoom} onInviteHandled={()=>setInviteRoom(undefined)} onBack={()=>{setMenuMode('menu');setScreen('home');}} onLocal={()=>{setMenuMode('multi');setScreen('local');}}/>}
      {screen === 'settings' && (
        <SettingsScreen
          config={config}
          preGame={pendingStart ? { table: startLabel, detail: startDetail } : undefined}
          onSave={saveSettings}
          onReplayTutorial={() => setTutorialKey(k => k + 1)}
          profile={<ProfileSettings />}
          onBack={() => {
            // Back from a pending game returns to its setup, not to the main menu.
            setMenuMode(pendingStart ? menuMode : 'menu');
            setPendingStart(null);
            setScreen('home');
          }}
        />
      )}
      {screen === 'game' && (
        <GameScreen
          key={gameKey}
          initialState={resumeSession?.state}
          initialView={resumeSession?.view}
          onPersist={solo?persistSolo:undefined}
          config={resumeSession?.state.config??normalizeVariantConfig({...config,variant:teamMode?'teams':'classic',playerCount:teamMode?4:config.playerCount})}
          playerNames={playerNames}
          onBack={() => { setMenuMode('menu'); setScreen('home'); }}
          hotseat={!solo}
          players={<GamePlayersButton onOpen={() => setGamePanelOpen(true)} />}
        />
      )}
      {screen === 'scores' && (
        <ScoreBoard
          onBack={() => setScreen('game')}
          gameState={null}
        />
      )}
      </div>
      {showShare && <ShareScreen onClose={() => setShowShare(false)} />}
      {/* 1.8.0: the players panel on the menus. */}
      {(screen === 'home' || screen === 'local' || screen === 'settings' || (screen === 'online' && !onlineInGame)) && (
        <PlayersPanel
          expanded={panelOpen}
          onExpandedChange={setPanelOpen}
          onCreateTable={() => { setPanelOpen(false); whenOnline(() => setScreen('online')); }}
          notifications={<NotificationToggle />}
        />
      )}
      {/* 1.8.1: during a game — bubble on wide screens, 👥 beside Menu on phones. */}
      {(screen === 'game' || (screen === 'online' && onlineInGame)) && (
        <PlayersPanel
          key="in-game"
          inGame
          expanded={gamePanelOpen}
          onExpandedChange={setGamePanelOpen}
          notifications={<NotificationToggle />}
        />
      )}
      <SocialOverlay
        onReply={() => (screen === 'game' || (screen === 'online' && onlineInGame) ? setGamePanelOpen(true) : setPanelOpen(true))}
        onJoin={(roomId) => { setPendingStart(null); setInviteRoom(roomId); setScreen('online'); }} />
      <PseudoGate />
      <StartupTutorial key={tutorialKey} />
      {/* Portrait only: the bottom of the screen is the banner slot. */}
      <AdBanner />
    </div>
  );
}
