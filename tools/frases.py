"""Fuente de las frases del juego. Genera voces.json:  python tools/frases.py

Cada clave de FRASES es un suceso; si tiene varias frases se guardan como id, id_2, id_3...
y el juego elige una al azar. Los vecinos hablan con la voz del color de quien juega.
"""
import json, os

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

P, B = 'pregonero', 'bandido'
FRASES = {
    # ---------------------------------------------------------------- pregonero
    'inicio': (P, ['¡Oíd, oíd, vecinos! ¡Se abre el valle! ¡Que empiece el reparto de tierras!',
                   '¡Bienvenidos al valle! Aquí hay ovejas, ladrillos... y mucho morro. ¡A jugar!',
                   '¡Atención, atención! Tierra nueva, vecinos nuevos y un bandido suelto. ¿Qué puede salir mal?']),
    'numeros': (P, ['¡Se destapan los números! Ahora veremos quién ha elegido bien.',
                    '¡Fuera trapos! Aquí están los números del valle.']),
    'tu_turno': (P, ['Te toca.', 'Tu turno, vecino.', '¡Venga, que es tu turno!', 'Te toca a ti. Los dados esperan.']),
    'num_2': (P, ['¡Sale un dos! Eso no sale nunca... y ha salido.']),
    'num_3': (P, ['Sale un tres.']),
    'num_4': (P, ['Sale un cuatro.']),
    'num_5': (P, ['Sale un cinco.']),
    'num_6': (P, ['¡Sale un seis!']),
    'num_7': (P, ['¡Siete!']),
    'num_8': (P, ['¡Sale un ocho!']),
    'num_9': (P, ['Sale un nueve.']),
    'num_10': (P, ['Sale un diez.']),
    'num_11': (P, ['Sale un once.']),
    'num_12': (P, ['¡Un doce! ¡Milagro en el valle!']),
    'carta': (P, ['Carta de progreso comprada. A ver qué sorpresa trae.', 'Otra carta de progreso al bolsillo.']),
    'alguacil': (P, ['¡Llega el alguacil! ¡Bandido, a otra parte!', '¡Paso al alguacil, que viene con prisa!', 'El alguacil se pone en marcha.']),
    'camineros': (P, ['¡Los peones camineros! Dos carreteras gratis.', '¡Cuadrilla de camineros! Dos tramos de regalo.']),
    'cosecha': (P, ['¡Buena cosecha! Dos cartas del granero.', '¡Qué año más bueno! Dos cartas de regalo.']),
    'acaparador': (P, ['¡Acaparador! Venga, todo el mundo a soltar.', '¡Acaparador! Ese se lo queda todo.']),
    'camino_largo': (P, ['¡Camino más largo! Dos puntos para quien más ha andado.', '¡El camino más largo cambia de dueño!']),
    'mayor_guardia': (P, ['¡Mayor guardia! Dos puntos por tener tantos alguaciles.', '¡La guardia más grande del valle!']),
    'victoria': (P, ['¡Se acabó! ¡Tenemos ganador en el valle!', '¡Victoria! ¡Que repiquen las campanas!', '¡Fin de la partida! El valle ya tiene dueño.']),
    'ev_bonanza_madera': (P, ['¡Oíd, oíd! Leñadores incansables: el bosque da madera de más durante tres turnos.']),
    'ev_bonanza_arcilla': (P, ['¡Oíd, oíd! Hornos encendidos: arcilla de más durante tres turnos.']),
    'ev_bonanza_lana': (P, ['¡Oíd, oíd! Las ovejas vienen lanudas: lana de más durante tres turnos.']),
    'ev_bonanza_trigo': (P, ['¡Oíd, oíd! Cosecha generosa: trigo de más durante tres turnos.']),
    'ev_bonanza_mineral': (P, ['¡Oíd, oíd! ¡Filón rico en la mina! Mineral de más durante tres turnos.']),
    'ev_plaga_madera': (P, ['¡Malas noticias! Incendio en el bosque: tres turnos sin madera.']),
    'ev_plaga_arcilla': (P, ['¡Malas noticias! Los cerros se inundan: tres turnos sin arcilla.']),
    'ev_plaga_lana': (P, ['¡Malas noticias! Las ovejas se han puesto malas: tres turnos sin lana.']),
    'ev_plaga_trigo': (P, ['¡Malas noticias! Plaga de langosta: tres turnos sin trigo.']),
    'ev_plaga_mineral': (P, ['¡Malas noticias! Derrumbe en la mina: tres turnos sin mineral.']),
    'ev_feria': (P, ['¡Feria en el valle! La banca cambia a tres por uno.']),
    'ev_impuestos': (P, ['¡Llegan los impuestos del señor! La banca cobra una carta más.']),
    'ev_diezmo': (P, ['¡El diezmo del rey! Quien tenga más de seis cartas, que entregue una.']),
    'ev_caridad': (P, ['¡Caridad del abad! El que va más atrás recibe una carta.']),
    'ev_fiesta': (P, ['¡Fiesta en las ciudades! Cada ciudad recibe una carta.']),
    'ev_mercader': (P, ['¡Mercader ambulante! Quien tiene el turno se lleva una carta.']),
    'ev_peregrinos': (P, ['¡Peregrinos en el valle! Los que menos tienen reciben una carta.']),
    'ev_noche': (P, ['Noche oscura en el valle: durante tres turnos, nadie puede robar.']),
    'ev_calma': (P, ['Día tranquilo en el valle. Aprovechad, que esto no dura.']),
    # ------------------------------------------------------------------ bandido
    'siete': (B, ['¡Jejeje! Un siete... ¿me echabais de menos?', '¡Siete! Hora de pasar por caja, vecinos.',
                  '¡Ay, el siete, mi número favorito!', '¡Siete! Esconded las ovejas, que vengo yo.']),
    'bandido': (B, ['Aquí me quedo. ¡Qué bien se vive a costa de los demás!', 'Me encanta este sitio... y más lo que hay en vuestros bolsillos.',
                    'Mmm, buenas vistas. Aquí ya no produce nadie.', '¿Que me vaya? ¡Pues me mudo aquí al lado!']),
    'robo': (B, ['Gracias por la cartita. ¡Jejeje!', '¡Qué ligera llevabas la bolsa!', '¿Eso era tuyo? ¡Era!',
                 'Una oveja más para mi rebaño. ¡Jejeje!', 'No llores, que es solo una carta.']),
    'ev_bandidos': (B, ['¡Bandidos en el camino! El que más tiene, suelta una cartita. ¡Jejeje!']),
}

# ------------------------------------------------------------- vecinos por color
VECINOS = {
    'rojo': {  # andaluz
        'poblado': ['¡Ozú, qué casita más apañá!', '¡Poblado nuevo, illo!'],
        'ciudad': ['¡Una ciudad, miarma! ¡Eso es poderío!', '¡Ahí queda eso: una ciudad como una catedral!'],
        'carretera': ['¡Carreterita pa llegar más lejos!', 'Otro tramito, que no se diga.'],
        'robado': ['¡Illo, deja eso, que es mío!', '¡Qué malaje tiene el bandido!'],
        'gana': ['¡Toma ya! ¡Esto lo celebramos con unas tapitas!'],
    },
    'azul': {  # abuela
        'poblado': ['¡Ay, qué casita más mona me he hecho!', '¡Un poblado nuevo! Ya tengo dónde poner la mecedora.'],
        'ciudad': ['¡Una ciudad! En mis tiempos esto era todo campo.', '¡Ciudad! Que se entere todo el valle.'],
        'carretera': ['Una carretera, para ir a misa más rápido.', 'Otro caminito, despacito y con buena letra.'],
        'robado': ['¡Sinvergüenza! ¡Devuélveme eso ahora mismo!', '¡A una abuela no se le roba, granuja!'],
        'gana': ['¡He ganado! ¡Y sin gafas!'],
    },
    'naranja': {  # viejo gruñón
        'poblado': ['Poblado. Y no me miréis así.', 'Hala, otro poblado. Que trabajen los demás.'],
        'ciudad': ['Ciudad. A ver ahora quién se ríe.', 'Una ciudad. Ya era hora, hombre.'],
        'carretera': ['Carretera. Cara, pero carretera.', 'Más camino. Para no veros de cerca.'],
        'robado': ['¡Pero bueno! ¿Otra vez a mí?', '¡Rediez! ¡Mis cartas!'],
        'gana': ['He ganado. Y ahora, todos a casita.'],
    },
    'blanco': {  # andaluza
        'poblado': ['¡Ay, mi casita! ¡Qué arte!', '¡Poblado nuevo, que me lo merezco!'],
        'ciudad': ['¡Ciudad, ciudad! ¡Y con fuente en la plaza!', '¡Mira qué ciudad me he hecho, chiquillo!'],
        'carretera': ['¡Carretera pa mí, que tengo prisa!', 'Un tramito más, que esto va pa largo.'],
        'robado': ['¡Niño, suelta eso, que te conozco!', '¡Ay, mi carta! ¡Qué poca vergüenza!'],
        'gana': ['¡He ganado! ¡Esto se celebra con una feria!'],
    },
}


def main():
    salida = {}
    def poner(base, voz, textos):
        for i, t in enumerate(textos):
            salida[base if i == 0 else f'{base}_{i + 1}'] = {'voz': voz, 'texto': t}
    for base, (voz, textos) in FRASES.items():
        poner(base, voz, textos)
    for color, sucesos in VECINOS.items():
        for suceso, textos in sucesos.items():
            poner(f'{color}_{suceso}', color, textos)
    with open(os.path.join(RAIZ, 'voces.json'), 'w', encoding='utf-8', newline='\n') as f:
        json.dump(salida, f, ensure_ascii=False, indent=2)
        f.write('\n')
    print(len(salida), 'frases,', sum(len(e['texto']) for e in salida.values()), 'caracteres')


if __name__ == '__main__':
    main()
