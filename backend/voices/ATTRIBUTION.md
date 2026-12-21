# Bundled Astrax narration voices

Astrax redistributes these Piper ONNX voice files for offline narration:

## English — Norman

- Model: `en_US-norman-medium`
- Dataset/model card: `english/MODEL_CARD`
- Dataset license: public domain
- Training data: LibriVox recordings assembled and trained by Bryce Beattie
- Source: https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/norman/medium

## Hindi — Rohan

- Model: `hi_IN-rohan-medium`
- Dataset/model card: `hindi/MODEL_CARD`
- Dataset: IIT Madras Indic TTS, "Hindi Mono Male"
- Voice license notice: https://www.iitm.ac.in/donlab/indictts/downloads/license.pdf
- Source: https://huggingface.co/rhasspy/piper-voices/tree/main/hi/hi_IN/rohan/medium
- Caveat: IIT Madras' license states use restrictions, including restrictions on
  resale, sublicensing, or reverse-engineering by downstream recipients. This
  voice is shipped with the license caveat disclosed; obtain legal review before
  distributing the installer commercially.

## Telugu — Venkatesh

- Model: `te_IN-venkatesh-medium`
- Dataset/model card: `telugu/MODEL_CARD`
- Dataset: AI4Bharat IndicVoices-R
- Dataset license: CC BY 4.0
- Attribution: AI4Bharat IndicVoices-R; voice trained by PravalX
- Source: https://huggingface.co/rhasspy/piper-voices/tree/main/te/te_IN/venkatesh/medium
- Source dataset: https://huggingface.co/datasets/ai4bharat/indicvoices_r
- Caveat: the voice card does not fully document its base-model provenance.

## Runtime

Speech is synthesized by Piper, GPL-3.0-or-later:

- Project: https://github.com/OHF-Voice/piper1-gpl
- License copy: `PIPER-GPL-3.0.txt`

Piper embeds espeak-ng for phonemization. The corresponding Piper package notices
and installed dependency licenses are included in the packaged application.
