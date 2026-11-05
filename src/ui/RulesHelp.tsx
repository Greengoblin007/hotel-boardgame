import { useState } from 'react';
import { useDialog } from './useDialog';
import { BANK_BONUS } from '../game/hotels';
import { fmt } from './assets';
import { tr, useLang } from './i18n';
import { resetTips } from './Tips';
import { Icon } from './Icon';

const icon = (name: string) => `/sprites/spaces/${name}.png`;

/** Botón «?» con un resumen visual de las reglas de MB. */
export function RulesHelp() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="icon-btn" onClick={() => setOpen(true)} title={tr('Reglas', 'Rules')} aria-label={tr('Reglas', 'Rules')}><Icon name="help" /></button>
      {open && <RulesModal onClose={() => setOpen(false)} />}
    </>
  );
}

/** Las reglas en una ventana (también desde el pie de la portada: FooterLinks). */
export function RulesModal({ onClose }: { onClose: () => void }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-box rules" ref={ref} role="dialog" aria-modal="true" aria-labelledby="rules-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 id="rules-title">{tr('Cómo se juega', 'How to play')}</h2>
          <button className="icon-btn modal-close" onClick={onClose} aria-label={tr('Cerrar', 'Close')} title={tr('Cerrar', 'Close')}><Icon name="close" /></button>
        </div>
        <Rules />
        <div className="rules-foot">
          <button onClick={() => { resetTips(); onClose(); }}>
            💡 {tr('Volver a ver los consejos de la primera partida', 'Show the first-game tips again')}
          </button>
        </div>
      </div>
    </div>
  );
}

function Rules() {
  const lang = useLang();
  // Las caras del dado de permisos, en cada idioma.
  const faces = {
    es: [<><b>Verde</b> (3 caras): permiso concedido, pagas el precio.</>, <><b>Rojo</b>: denegado, no construyes.</>, <><b>H</b>: ¡gratis!</>, <><b>2</b>: concedido pagando el doble.</>],
    en: [<><b>Green</b> (3 faces): permit granted, you pay the price.</>, <><b>Red</b>: denied, nothing is built.</>, <><b>H</b>: free!</>, <><b>2</b>: granted at double price.</>],
    fr: [<><b>Vert</b> (3 faces) : permis accordé, tu paies le prix.</>, <><b>Rouge</b> : refusé, tu ne construis rien.</>, <><b>H</b> : gratuit !</>, <><b>2</b> : accordé au double du prix.</>],
    de: [<><b>Grün</b> (3 Seiten): genehmigt, du zahlst den Preis.</>, <><b>Rot</b>: abgelehnt, nichts wird gebaut.</>, <><b>H</b>: gratis!</>, <><b>2</b>: genehmigt zum doppelten Preis.</>],
    it: [<><b>Verde</b> (3 facce): permesso concesso, paghi il prezzo.</>, <><b>Rosso</b>: negato, non costruisci.</>, <><b>H</b>: gratis!</>, <><b>2</b>: concesso al doppio del prezzo.</>],
    pt: [<><b>Verde</b> (3 faces): alvará concedido, você paga o preço.</>, <><b>Vermelho</b>: negado, você não constrói.</>, <><b>H</b>: grátis!</>, <><b>2</b>: concedido pelo dobro do preço.</>],
  }[lang];
  const die = (
    <>
      <li><span className="mini-face"><i className="g" /></span><span>{faces[0]}</span></li>
      <li><span className="mini-face"><i className="r" /></span><span>{faces[1]}</span></li>
      <li><span className="mini-face">H</span><span>{faces[2]}</span></li>
      <li><span className="mini-face">2</span><span>{faces[3]}</span></li>
    </>
  );
  if (lang === 'fr') {
    return (
      <>
        <p className="rules-goal">Achète des terrains, construis des hôtels et place des entrées. Quiconque s'arrête devant une de tes entrées paie le séjour. <b>Le dernier joueur qui n'a pas fait faillite gagne.</b></p>
        <div className="rules-grid">
          <section>
            <h3>Les cases</h3>
            <ul className="rules-spaces">
              <li><img src={icon('arrow')} alt="" /><span><b>Départ</b> : la première case du parcours.</span></li>
              <li><img src={icon('buy')} alt="" /><span><b>Acheter un terrain</b> d'un hôtel à côté de la case. S'il appartient à un autre joueur et n'a encore aucun bâtiment, tu le lui achètes de force à moitié prix.</span></li>
              <li><img src={icon('build')} alt="" /><span><b>Construire</b> : choisis des bâtiments pour un de tes hôtels et lance le dé des permis.</span></li>
              <li><img src={icon('freeBuild')} alt="" /><span><b>Bâtiment gratuit</b> dans un de tes hôtels.</span></li>
              <li><img src={icon('freeEntrance')} alt="" /><span><b>Entrée gratuite</b> pour un de tes hôtels qui a déjà un bâtiment.</span></li>
            </ul>
          </section>
          <section>
            <h3>Le dé des permis</h3>
            <ul className="rules-die">{die}</ul>
            <p className="rules-note">Le premier bâtiment est le bâtiment principal ; les annexes et l'espace loisirs (une fois l'hôtel complet) augmentent ses étoiles et le prix de la nuit.</p>
          </section>
          <section>
            <h3>Séjours</h3>
            <p>Si tu t'arrêtes devant l'<span className="entr">entrée</span> d'un autre joueur, lance le dé normal : c'est le nombre de <b>nuits</b>. Tu paies nuits × prix de la nuit (touche ou survole une entrée pour le voir).</p>
            <p>Si tu ne peux pas payer, tu mets tes hôtels aux enchères jusqu'à régler la dette. Sans argent ni hôtels, tu es <b>ruiné</b>.</p>
          </section>
          <section>
            <h3>Banque, Mairie et tours</h3>
            <p>🏦 En passant par la <b>Banque</b>, tu touches {fmt(BANK_BONUS)} (à 3 joueurs ou plus, elle ne paie plus quand il n'en reste que deux).</p>
            <p>🏛️ En passant par la <b>Mairie</b>, tu peux acheter des entrées pour tes hôtels qui ont un bâtiment.</p>
            <p>🎲 Au début, tout le monde lance le dé : le plus haut commence ; en cas d'égalité, on relance.</p>
          </section>
        </div>
      </>
    );
  }
  if (lang === 'it') {
    return (
      <>
        <p className="rules-goal">Compra terreni, costruisci hotel e piazza ingressi. Chi si ferma davanti a un tuo ingresso paga il soggiorno. <b>Vince l'ultimo giocatore che non è in bancarotta.</b></p>
        <div className="rules-grid">
          <section>
            <h3>Le caselle</h3>
            <ul className="rules-spaces">
              <li><img src={icon('arrow')} alt="" /><span><b>Partenza</b>: la prima casella del percorso.</span></li>
              <li><img src={icon('buy')} alt="" /><span><b>Compra il terreno</b> di un hotel accanto alla casella. Se è di un altro e non ha ancora edifici, glielo compri per forza a metà prezzo.</span></li>
              <li><img src={icon('build')} alt="" /><span><b>Costruisci</b>: scegli gli edifici per uno dei tuoi hotel e lancia il dado dei permessi.</span></li>
              <li><img src={icon('freeBuild')} alt="" /><span><b>Edificio gratis</b> in uno dei tuoi hotel.</span></li>
              <li><img src={icon('freeEntrance')} alt="" /><span><b>Ingresso gratis</b> per un tuo hotel che ha già un edificio.</span></li>
            </ul>
          </section>
          <section>
            <h3>Il dado dei permessi</h3>
            <ul className="rules-die">{die}</ul>
            <p className="rules-note">Il primo edificio è quello principale; gli annessi e l'area svago (con l'hotel completo) aumentano le stelle e il prezzo per notte.</p>
          </section>
          <section>
            <h3>Soggiorni</h3>
            <p>Se ti fermi davanti all'<span className="entr">ingresso</span> di un altro, lanci il dado normale: sono le <b>notti</b>. Paghi notti × prezzo per notte (tocca o passa il mouse su un ingresso per vederlo).</p>
            <p>Se non puoi pagare, metti all'asta i tuoi hotel finché non saldi il debito. Senza soldi né hotel, sei <b>in bancarotta</b>.</p>
          </section>
          <section>
            <h3>Banca, Municipio e turni</h3>
            <p>🏦 Passando dalla <b>Banca</b> incassi {fmt(BANK_BONUS)} (con 3 o più giocatori, smette di pagare quando ne restano solo due).</p>
            <p>🏛️ Passando dal <b>Municipio</b> puoi comprare ingressi per i tuoi hotel con edifici.</p>
            <p>🎲 All'inizio tutti lanciano il dado: comincia chi fa di più; in caso di parità si rilancia.</p>
          </section>
        </div>
      </>
    );
  }
  if (lang === 'pt') {
    return (
      <>
        <p className="rules-goal">Compre terrenos, construa hotéis e coloque entradas. Quem parar diante de uma entrada sua paga a estadia. <b>Vence o último jogador que não falir.</b></p>
        <div className="rules-grid">
          <section>
            <h3>As casas</h3>
            <ul className="rules-spaces">
              <li><img src={icon('arrow')} alt="" /><span><b>Saída</b>: a primeira casa do percurso.</span></li>
              <li><img src={icon('buy')} alt="" /><span><b>Comprar terreno</b> de um hotel ao lado da casa. Se for de outro jogador e ainda não tiver edifícios, você o compra à força pela metade do preço.</span></li>
              <li><img src={icon('build')} alt="" /><span><b>Construir</b>: escolha edifícios para um dos seus hotéis e role o dado de alvarás.</span></li>
              <li><img src={icon('freeBuild')} alt="" /><span><b>Edifício grátis</b> em um dos seus hotéis.</span></li>
              <li><img src={icon('freeEntrance')} alt="" /><span><b>Entrada grátis</b> para um hotel seu que já tenha edifício.</span></li>
            </ul>
          </section>
          <section>
            <h3>O dado de alvarás</h3>
            <ul className="rules-die">{die}</ul>
            <p className="rules-note">O primeiro edifício é o principal; os anexos e a área de lazer (com o hotel completo) aumentam as estrelas e o preço da diária.</p>
          </section>
          <section>
            <h3>Estadias</h3>
            <p>Se você parar diante da <span className="entr">entrada</span> de outro jogador, role o dado normal: são as <b>noites</b>. Você paga noites × preço da diária (toque ou passe o mouse sobre uma entrada para ver).</p>
            <p>Se não puder pagar, você leiloa seus hotéis até quitar a dívida. Sem dinheiro e sem hotéis, você está <b>falido</b>.</p>
          </section>
          <section>
            <h3>Banco, Prefeitura e turnos</h3>
            <p>🏦 Ao passar pelo <b>Banco</b> você recebe {fmt(BANK_BONUS)} (com 3 ou mais jogadores, ele para de pagar quando só restam dois).</p>
            <p>🏛️ Ao passar pela <b>Prefeitura</b> você pode comprar entradas para seus hotéis com edifício.</p>
            <p>🎲 No início, todos rolam o dado: começa quem tirar mais; empates rolam de novo.</p>
          </section>
        </div>
      </>
    );
  }
  if (lang === 'de') {
    return (
      <>
        <p className="rules-goal">Kaufe Grundstücke, baue Hotels und setze Eingänge. Wer vor einem deiner Eingänge landet, bezahlt den Aufenthalt. <b>Wer als Letzter nicht pleite ist, gewinnt.</b></p>
        <div className="rules-grid">
          <section>
            <h3>Die Felder</h3>
            <ul className="rules-spaces">
              <li><img src={icon('arrow')} alt="" /><span><b>Start</b>: das erste Feld der Strecke.</span></li>
              <li><img src={icon('buy')} alt="" /><span><b>Grundstück kaufen</b> von einem Hotel neben dem Feld. Gehört es einem anderen und hat noch keine Gebäude, kaufst du es ihm zum halben Preis ab (Zwangskauf).</span></li>
              <li><img src={icon('build')} alt="" /><span><b>Bauen</b>: Wähle Gebäude für eines deiner Hotels und wirf den Baugenehmigungswürfel.</span></li>
              <li><img src={icon('freeBuild')} alt="" /><span><b>Gratis-Gebäude</b> in einem deiner Hotels.</span></li>
              <li><img src={icon('freeEntrance')} alt="" /><span><b>Gratis-Eingang</b> für ein Hotel von dir, das schon ein Gebäude hat.</span></li>
            </ul>
          </section>
          <section>
            <h3>Der Baugenehmigungswürfel</h3>
            <ul className="rules-die">{die}</ul>
            <p className="rules-note">Das erste Gebäude ist das Hauptgebäude; Anbauten und die Freizeitanlage (wenn das Hotel komplett ist) erhöhen Sterne und Übernachtungspreis.</p>
          </section>
          <section>
            <h3>Aufenthalte</h3>
            <p>Landest du vor dem <span className="entr">Eingang</span> eines anderen, wirfst du den normalen Würfel: Das sind die <b>Nächte</b>. Du zahlst Nächte × Preis pro Nacht (tippe auf einen Eingang oder fahre mit der Maus darüber, um ihn zu sehen).</p>
            <p>Kannst du nicht zahlen, versteigerst du deine Hotels, bis die Schuld beglichen ist. Ohne Geld und ohne Hotels bist du <b>pleite</b>.</p>
          </section>
          <section>
            <h3>Bank, Rathaus und Züge</h3>
            <p>🏦 Wenn du an der <b>Bank</b> vorbeikommst, bekommst du {fmt(BANK_BONUS)} (ab 3 Spielern zahlt sie nicht mehr, wenn nur noch zwei übrig sind).</p>
            <p>🏛️ Wenn du am <b>Rathaus</b> vorbeikommst, kannst du Eingänge für deine Hotels mit Gebäude kaufen.</p>
            <p>🎲 Zu Beginn würfeln alle: Wer am höchsten würfelt, fängt an; bei Gleichstand wird neu gewürfelt.</p>
          </section>
        </div>
      </>
    );
  }
  if (lang === 'en') {
    return (
      <>
        <p className="rules-goal">Buy land, build hotels and place entrances. Anyone who lands in front of one of your entrances pays for the stay. <b>The last player who isn't bankrupt wins.</b></p>
        <div className="rules-grid">
          <section>
            <h3>The spaces</h3>
            <ul className="rules-spaces">
              <li><img src={icon('arrow')} alt="" /><span><b>Start</b>: the first space of the track.</span></li>
              <li><img src={icon('buy')} alt="" /><span><b>Buy land</b> of a hotel next to the space. If it belongs to someone else and has no buildings yet, you force-buy it for half price.</span></li>
              <li><img src={icon('build')} alt="" /><span><b>Build</b>: choose buildings for one of your hotels and roll the permit die.</span></li>
              <li><img src={icon('freeBuild')} alt="" /><span><b>Free building</b> at one of your hotels.</span></li>
              <li><img src={icon('freeEntrance')} alt="" /><span><b>Free entrance</b> for one of your hotels that already has a building.</span></li>
            </ul>
          </section>
          <section>
            <h3>The permit die</h3>
            <ul className="rules-die">{die}</ul>
            <p className="rules-note">The first building is the main hotel; the annexes and the leisure area (once the hotel is complete) raise its stars and nightly rate.</p>
          </section>
          <section>
            <h3>Stays</h3>
            <p>If you land in front of a rival's <span className="entr">entrance</span>, roll the normal die: that's the number of <b>nights</b>. You pay nights × nightly rate (tap or hover over an entrance to see it).</p>
            <p>If you can't pay, you auction your hotels until the debt is settled. With no money and no hotels, you're <b>bankrupt</b>.</p>
          </section>
          <section>
            <h3>Bank, Town Hall and turns</h3>
            <p>🏦 Passing the <b>Bank</b> pays you {fmt(BANK_BONUS)} (with 3 or more players, it stops paying when only two are left).</p>
            <p>🏛️ Passing the <b>Town Hall</b> lets you buy entrances for your hotels with buildings.</p>
            <p>🎲 At the start everyone rolls: the highest goes first; ties roll again.</p>
          </section>
        </div>
      </>
    );
  }
  return (
    <>
      <p className="rules-goal">Compra terrenos, construye hoteles y pon entradas. Quien caiga delante de una entrada tuya paga la estancia. <b>Gana quien aguante hasta el final sin arruinarse.</b></p>
      <div className="rules-grid">
        <section>
          <h3>Las casillas</h3>
          <ul className="rules-spaces">
            <li><img src={icon('arrow')} alt="" /><span><b>Salida</b>: la primera casilla del recorrido.</span></li>
            <li><img src={icon('buy')} alt="" /><span><b>Comprar terreno</b> de un hotel junto a la casilla. Si es de otro y aún no tiene edificios, se lo compras a la fuerza por la mitad.</span></li>
            <li><img src={icon('build')} alt="" /><span><b>Construir</b>: eliges edificios de uno de tus hoteles y tiras el dado de permisos.</span></li>
            <li><img src={icon('freeBuild')} alt="" /><span><b>Edificio gratis</b> en uno de tus hoteles.</span></li>
            <li><img src={icon('freeEntrance')} alt="" /><span><b>Entrada gratis</b> para un hotel tuyo que ya tenga edificio.</span></li>
          </ul>
        </section>
        <section>
          <h3>El dado de permisos</h3>
          <ul className="rules-die">{die}</ul>
          <p className="rules-note">El primer edificio es el hotel principal; los anexos y la zona recreativa (con el hotel completo) suben las estrellas y el precio por noche.</p>
        </section>
        <section>
          <h3>Estancias</h3>
          <p>Si caes delante de una <span className="entr">entrada</span> de otro, tiras el dado normal: son las <b>noches</b>. Pagas noches × precio por noche (toca o pasa el ratón por una entrada para verlo).</p>
          <p>Si no puedes pagar, subastas tus hoteles hasta saldar la deuda. Sin dinero ni hoteles, caes en <b>bancarrota</b>.</p>
        </section>
        <section>
          <h3>Banco, Ayuntamiento y turnos</h3>
          <p>🏦 Al pasar por el <b>Banco</b> cobras {fmt(BANK_BONUS)} (con 3 o más jugadores, deja de pagar cuando solo quedan dos).</p>
          <p>🏛️ Al pasar por el <b>Ayuntamiento</b> puedes comprar entradas para tus hoteles con edificio.</p>
          <p>🎲 Al empezar, todos tiran: empieza el que saque más; los empatados repiten.</p>
        </section>
      </div>
    </>
  );
}
